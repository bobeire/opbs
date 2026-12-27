import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import { runOAuthLoopback, postForm, httpJson, httpRequest } from './oauth';

/**
 * OneDrive personal/business destination backed by Microsoft Graph and the
 * user's own Entra app registration (public client, PKCE, no embedded secrets).
 * Files live under the app's special app folder (`Files.ReadWrite.AppFolder`).
 */

export interface OneDriveProfileSettings {
  clientId: string;
  /** Entra authority tenant: common (default), consumers, organizations or a tenant id. */
  tenant: string;
  remotePath: string;
  /** Encrypted at rest in settings.json. */
  refreshToken: string;
  account: string;
}

export interface OneDriveConfig {
  clientId: string;
  tenant: string;
  remotePath: string;
  refreshToken: string;
  account?: string;
  /** Test overrides; not exposed in Settings. */
  apiBase?: string;
  loginBase?: string;
}

export interface ParsedOneDriveLocation {
  remotePath: string;
}

export function parseOneDriveLocation(uri: string): ParsedOneDriveLocation {
  const trimmed = uri.trim();
  if (!/^onedrive:\/\//i.test(trimmed)) throw new Error(`Not a OneDrive location: ${uri}`);
  const rest = trimmed.slice('onedrive://'.length).split(/[?#]/)[0];
  let remotePath = rest;
  try {
    remotePath = decodeURIComponent(rest);
  } catch {
    /* keep raw */
  }
  return { remotePath: remotePath.replace(/^\/+|\/+$/g, '') };
}

export function resolveOneDriveConfig(
  profile: Partial<OneDriveProfileSettings> | undefined,
  uri: string,
  env: NodeJS.ProcessEnv = process.env
): OneDriveConfig {
  const parsed = parseOneDriveLocation(uri);
  return {
    clientId: profile?.clientId || env.OPBS_ONEDRIVE_CLIENT_ID || '',
    tenant: profile?.tenant || env.OPBS_ONEDRIVE_TENANT || 'common',
    remotePath: parsed.remotePath || profile?.remotePath || '',
    refreshToken: profile?.refreshToken || env.OPBS_ONEDRIVE_REFRESH_TOKEN || '',
    account: profile?.account
  };
}

const ONEDRIVE_SCOPE = 'offline_access Files.ReadWrite.AppFolder User.Read';

function tokenEndpoint(loginBase: string, tenant: string): string {
  return `${loginBase.replace(/\/+$/, '')}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
}

function authorizeEndpoint(loginBase: string, tenant: string): string {
  return `${loginBase.replace(/\/+$/, '')}/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`;
}

export interface OneDriveSignInResult {
  refreshToken: string;
  accessToken: string;
  account: string;
}

/** Run the loopback PKCE sign-in and return a refresh token + account label. */
export async function signInOneDrive(options: {
  clientId: string;
  tenant: string;
  openUrl: (url: string) => Promise<unknown> | unknown;
  loginBase?: string;
  apiBase?: string;
}): Promise<OneDriveSignInResult> {
  if (!options.clientId.trim()) throw new Error('Enter the Microsoft Entra application (client) ID first');
  const loginBase = options.loginBase ?? 'https://login.microsoftonline.com';
  const apiBase = options.apiBase ?? 'https://graph.microsoft.com/v1.0';
  const result = await runOAuthLoopback({
    openUrl: options.openUrl,
    buildAuthUrl: (redirectUri, state, pkce) => {
      const params = new URLSearchParams({
        client_id: options.clientId.trim(),
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: ONEDRIVE_SCOPE,
        state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256'
      });
      return `${authorizeEndpoint(loginBase, options.tenant || 'common')}?${params.toString()}`;
    }
  });
  const token = await postForm(tokenEndpoint(loginBase, options.tenant || 'common'), {
    client_id: options.clientId.trim(),
    grant_type: 'authorization_code',
    code: result.code,
    redirect_uri: result.redirectUri,
    code_verifier: result.codeVerifier,
    scope: ONEDRIVE_SCOPE
  });
  if (!token?.refresh_token || !token?.access_token) {
    throw new Error('Microsoft sign-in did not return a refresh token (check offline_access and app permissions)');
  }
  let account = '';
  try {
    const me = await httpJson('GET', `${apiBase}/me?$select=displayName,userPrincipalName`, {
      headers: { Authorization: `Bearer ${token.access_token}` }
    });
    if (me.status >= 200 && me.status < 300) {
      account = me.body?.userPrincipalName || me.body?.displayName || '';
    }
  } catch {
    /* account label is optional */
  }
  return { refreshToken: String(token.refresh_token), accessToken: String(token.access_token), account };
}

function joinPath(...parts: string[]): string {
  return parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
}

function encodeGraphPath(pathValue: string): string {
  return pathValue
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function escapeOData(value: string): string {
  return value.replace(/'/g, "''");
}

interface StreamResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  stream: http.IncomingMessage;
}

export class OneDriveStore {
  private readonly config: OneDriveConfig;
  private readonly apiBase: string;
  private readonly loginBase: string;
  private readonly createdFolders = new Set<string>();
  private accessToken: string;
  private accessTokenExpiresAt: number;

  constructor(options: { config: OneDriveConfig; accessToken?: string }) {
    this.config = options.config;
    this.apiBase = (options.config.apiBase ?? 'https://graph.microsoft.com/v1.0').replace(/\/+$/, '');
    this.loginBase = options.config.loginBase ?? 'https://login.microsoftonline.com';
    this.accessToken = options.accessToken ?? '';
    this.accessTokenExpiresAt = options.accessToken ? Number.POSITIVE_INFINITY : 0;
  }

  private async getToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) return this.accessToken;
    if (!this.config.clientId || !this.config.refreshToken) {
      throw new Error('OneDrive is not signed in (set a client ID and use Sign in, or OPBS_ONEDRIVE_CLIENT_ID / OPBS_ONEDRIVE_REFRESH_TOKEN)');
    }
    const token = await postForm(tokenEndpoint(this.loginBase, this.config.tenant || 'common'), {
      client_id: this.config.clientId,
      grant_type: 'refresh_token',
      refresh_token: this.config.refreshToken,
      scope: ONEDRIVE_SCOPE
    });
    if (!token?.access_token) throw new Error('OneDrive token refresh returned no access token');
    this.accessToken = String(token.access_token);
    this.accessTokenExpiresAt = Date.now() + Number(token.expires_in ?? 3600) * 1000;
    return this.accessToken;
  }

  private async authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    return { Authorization: `Bearer ${await this.getToken()}`, ...extra };
  }

  private openStream(method: string, url: string, headers: Record<string, string>, body?: Buffer): Promise<StreamResponse> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(url);
      const mod = parsed.protocol === 'https:' ? https : http;
      const req = mod.request(
        {
          method,
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80,
          path: parsed.pathname + parsed.search,
          headers
        },
        (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers, stream: res })
      );
      req.on('error', reject);
      req.setTimeout(300_000, () => req.destroy(new Error(`OneDrive ${method} timed out`)));
      if (body) req.end(body);
      else req.end();
    });
  }

  private async requestWithRedirects(
    method: string,
    url: string,
    options: { headers?: Record<string, string>; body?: Buffer; redirects?: number } = {}
  ): Promise<StreamResponse> {
    let current = url;
    const redirects = options.redirects ?? 0;
    let headers = { ...(options.headers ?? {}) };
    for (let i = 0; i < 6; i++) {
      const res = await this.openStream(method, current, headers, options.body);
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
        res.stream.resume();
        const next = new URL(String(res.headers.location), current);
        if (next.host !== new URL(current).host) {
          headers = { ...headers };
          delete headers.Authorization;
        }
        current = next.toString();
        continue;
      }
      return res;
    }
    throw new Error(`OneDrive request redirected too many times (${redirects})`);
  }

  private async readStream(res: StreamResponse): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of res.stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }

  private itemUrl(fullPath: string): string {
    const suffix = encodeGraphPath(fullPath);
    return suffix ? `${this.apiBase}/me/drive/special/approot:/${suffix}` : `${this.apiBase}/me/drive/special/approot`;
  }

  private async ensureFolders(pathValue: string): Promise<void> {
    const clean = joinPath(pathValue);
    if (!clean) return;
    const segments = clean.split('/');
    let current = '';
    for (const segment of segments) {
      const next = current ? `${current}/${segment}` : segment;
      if (!this.createdFolders.has(next)) {
        const parentUrl = current
          ? `${this.apiBase}/me/drive/special/approot:/${encodeGraphPath(current)}:/children`
          : `${this.apiBase}/me/drive/special/approot/children`;
        const res = await httpJson('POST', parentUrl, {
          headers: { ...(await this.authHeaders()), 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: segment, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' })
        });
        if (!(res.status >= 200 && res.status < 300) && res.status !== 409) {
          throw new Error(`OneDrive folder create failed for ${next}: HTTP ${res.status} ${res.text.slice(0, 200)}`);
        }
        this.createdFolders.add(next);
      }
      current = next;
    }
  }

  private async uploadBufferToPath(data: Buffer, fullPath: string): Promise<void> {
    if (data.length <= 4 * 1024 * 1024) {
      const res = await httpRequest('PUT', `${this.itemUrl(fullPath)}:/content`, {
        headers: await this.authHeaders({ 'Content-Type': 'application/octet-stream' }),
        body: data
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`OneDrive PUT ${fullPath} failed: HTTP ${res.status} ${res.buffer.toString('utf8').slice(0, 200)}`);
      }
      return;
    }
    const sessionRes = await httpJson('POST', `${this.itemUrl(fullPath)}:/createUploadSession`, {
      headers: { ...(await this.authHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace', name: fullPath.split('/').pop() } })
    });
    if (sessionRes.status < 200 || sessionRes.status >= 300 || !sessionRes.body?.uploadUrl) {
      throw new Error(`OneDrive upload session failed: HTTP ${sessionRes.status} ${sessionRes.text.slice(0, 200)}`);
    }
    await this.uploadChunks(Buffer.isBuffer(data) ? [data] : [], String(sessionRes.body.uploadUrl));
  }

  private async uploadSessionFromFile(localPath: string, fullPath: string): Promise<void> {
    const size = fs.statSync(localPath).size;
    if (size <= 4 * 1024 * 1024) {
      await this.uploadBufferToPath(fs.readFileSync(localPath), fullPath);
      return;
    }
    const sessionRes = await httpJson('POST', `${this.itemUrl(fullPath)}:/createUploadSession`, {
      headers: { ...(await this.authHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace', name: fullPath.split('/').pop() } })
    });
    if (sessionRes.status < 200 || sessionRes.status >= 300 || !sessionRes.body?.uploadUrl) {
      throw new Error(`OneDrive upload session failed: HTTP ${sessionRes.status} ${sessionRes.text.slice(0, 200)}`);
    }
    const uploadUrl = String(sessionRes.body.uploadUrl);
    const chunkSize = 4 * 1024 * 1024;
    const handle = await fs.promises.open(localPath, 'r');
    try {
      const buffer = Buffer.alloc(chunkSize);
      let offset = 0;
      while (offset < size) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(chunkSize, size - offset), offset);
        if (bytesRead <= 0) break;
        const end = offset + bytesRead - 1;
        const res = await httpRequest('PUT', uploadUrl, {
          headers: { 'Content-Range': `bytes ${offset}-${end}/${size}` },
          body: Buffer.from(buffer.subarray(0, bytesRead))
        });
        if (!((res.status >= 200 && res.status < 300) || res.status === 202)) {
          throw new Error(`OneDrive upload chunk ${offset}-${end} failed: HTTP ${res.status} ${res.buffer.toString('utf8').slice(0, 200)}`);
        }
        offset += bytesRead;
      }
    } finally {
      await handle.close();
    }
  }

  private async uploadChunks(chunks: Buffer[], uploadUrl: string): Promise<void> {
    let data: Buffer;
    let size: number;
    if (chunks.length === 1) {
      data = chunks[0];
      size = data.length;
    } else {
      data = Buffer.concat(chunks);
      size = data.length;
    }
    const chunkSize = 4 * 1024 * 1024;
    for (let offset = 0; offset < size; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, size) - 1;
      const res = await httpRequest('PUT', uploadUrl, {
        headers: { 'Content-Range': `bytes ${offset}-${end}/${size}` },
        body: data.subarray(offset, end + 1)
      });
      if (!((res.status >= 200 && res.status < 300) || res.status === 202)) {
        throw new Error(`OneDrive upload chunk failed: HTTP ${res.status} ${res.buffer.toString('utf8').slice(0, 200)}`);
      }
    }
  }

  async put(key: string, data: Buffer): Promise<void> {
    const fullPath = joinPath(this.config.remotePath, key);
    const slash = fullPath.lastIndexOf('/');
    if (slash > 0) await this.ensureFolders(fullPath.slice(0, slash));
    await this.uploadBufferToPath(data, fullPath);
  }

  async uploadFile(localPath: string, key: string): Promise<void> {
    const fullPath = joinPath(this.config.remotePath, key);
    const slash = fullPath.lastIndexOf('/');
    if (slash > 0) await this.ensureFolders(fullPath.slice(0, slash));
    await this.uploadSessionFromFile(localPath, fullPath);
  }

  private async findItem(fullPath: string): Promise<{ id: string; size: number; name: string } | null> {
    const res = await httpJson('GET', `${this.itemUrl(fullPath)}?$select=id,name,size`, {
      headers: await this.authHeaders()
    });
    if (res.status === 404) return null;
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`OneDrive GET item ${fullPath} failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
    }
    return { id: String(res.body.id ?? ''), size: Number(res.body.size ?? 0), name: String(res.body.name ?? '') };
  }

  async getRange(key: string, offset: number, length: number): Promise<Buffer> {
    if (length <= 0) return Buffer.alloc(0);
    const fullPath = joinPath(this.config.remotePath, key);
    const res = await this.requestWithRedirects('GET', `${this.itemUrl(fullPath)}:/content`, {
      headers: await this.authHeaders({ Range: `bytes=${offset}-${offset + length - 1}` })
    });
    if (res.status !== 206 && res.status !== 200) {
      const body = (await this.readStream(res)).toString('utf8').slice(0, 200);
      throw new Error(`OneDrive GET range ${key} failed: HTTP ${res.status} ${body}`);
    }
    const buf = await this.readStream(res);
    return res.status === 206 ? buf.subarray(0, length) : buf.subarray(offset, offset + length);
  }

  async get(key: string): Promise<Buffer> {
    const fullPath = joinPath(this.config.remotePath, key);
    const res = await this.requestWithRedirects('GET', `${this.itemUrl(fullPath)}:/content`, {
      headers: await this.authHeaders()
    });
    const buf = await this.readStream(res);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`OneDrive GET ${key} failed: HTTP ${res.status} ${buf.toString('utf8').slice(0, 200)}`);
    }
    return buf;
  }

  async downloadFile(key: string, destPath: string, onProgress?: (bytes: number) => void): Promise<void> {
    const fullPath = joinPath(this.config.remotePath, key);
    const res = await this.requestWithRedirects('GET', `${this.itemUrl(fullPath)}:/content`, {
      headers: await this.authHeaders()
    });
    if (res.status !== 200 && res.status !== 206) {
      const body = (await this.readStream(res)).toString('utf8').slice(0, 200);
      throw new Error(`OneDrive download ${key} failed: HTTP ${res.status} ${body}`);
    }
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(destPath);
      let written = 0;
      res.stream.on('data', (chunk: Buffer) => {
        written += chunk.length;
        onProgress?.(written);
      });
      res.stream.on('error', (err) => {
        ws.destroy();
        reject(err);
      });
      ws.on('error', (err) => {
        res.stream.destroy();
        reject(err);
      });
      ws.on('finish', () => resolve());
      res.stream.pipe(ws);
    });
  }

  async delete(key: string): Promise<void> {
    const fullPath = joinPath(this.config.remotePath, key);
    const res = await httpJson('DELETE', this.itemUrl(fullPath), { headers: await this.authHeaders() });
    if (res.status === 404) return;
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`OneDrive DELETE ${key} failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
    }
  }

  async list(prefix?: string): Promise<string[]> {
    return (await this.listWithMeta(prefix)).map((item) => item.key);
  }

  async listWithMeta(prefix?: string): Promise<Array<{ key: string; size: number }>> {
    const out: Array<{ key: string; size: number }> = [];
    await this.listFolder(this.config.remotePath, '', out, 0);
    let effectivePrefix = prefix ?? '';
    const base = this.config.remotePath;
    if (base && effectivePrefix.startsWith(base + '/')) effectivePrefix = effectivePrefix.slice(base.length + 1);
    const filtered = effectivePrefix ? out.filter((item) => item.key.startsWith(effectivePrefix)) : out;
    return filtered.sort((a, b) => a.key.localeCompare(b.key));
  }

  private async listFolder(folder: string, keyPrefix: string, out: Array<{ key: string; size: number }>, depth: number): Promise<void> {
    if (depth > 16) return;
    let url = folder
      ? `${this.apiBase}/me/drive/special/approot:/${encodeGraphPath(folder)}:/children?$top=200&$select=name,size,folder,file`
      : `${this.apiBase}/me/drive/special/approot/children?$top=200&$select=name,size,folder,file`;
    while (url) {
      const res = await httpJson('GET', url, { headers: await this.authHeaders() });
      if (res.status === 404) return;
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`OneDrive list ${folder || '/'} failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const items: any[] = Array.isArray(res.body?.value) ? res.body.value : [];
      for (const item of items) {
        const name = String(item.name ?? '');
        if (!name) continue;
        const childPath = joinPath(folder, name);
        const childKey = keyPrefix ? `${keyPrefix}/${name}` : name;
        if (item.folder) {
          await this.listFolder(childPath, childKey, out, depth + 1);
        } else {
          out.push({ key: childKey, size: Number(item.size ?? 0) });
        }
      }
      url = typeof res.body?.['@odata.nextLink'] === 'string' ? res.body['@odata.nextLink'] : '';
    }
  }

  resolveKey(key: string): string {
    return joinPath(this.config.remotePath, key);
  }
}

export { escapeOData as escapeOneDriveOData };
