import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import { runOAuthLoopback, postForm, httpJson, httpRequest } from './oauth';

/**
 * Google Drive destination (My Drive, app-created files via `drive.file`),
 * using the user's own Google OAuth desktop client ID/secret. Folders are
 * created on demand and resolved by name; uploads use resumable sessions so
 * large image volumes stream without buffering.
 */

export interface GDriveProfileSettings {
  clientId: string;
  clientSecret: string;
  remotePath: string;
  /** Encrypted at rest in settings.json. */
  refreshToken: string;
  account: string;
}

export interface GDriveConfig {
  clientId: string;
  clientSecret: string;
  remotePath: string;
  refreshToken: string;
  account?: string;
  apiBase?: string;
  uploadBase?: string;
  tokenBase?: string;
  authBase?: string;
}

export interface ParsedGDriveLocation {
  remotePath: string;
}

export function parseGDriveLocation(uri: string): ParsedGDriveLocation {
  const trimmed = uri.trim();
  if (!/^gdrive:\/\//i.test(trimmed)) throw new Error(`Not a Google Drive location: ${uri}`);
  const rest = trimmed.slice('gdrive://'.length).split(/[?#]/)[0];
  let remotePath = rest;
  try {
    remotePath = decodeURIComponent(rest);
  } catch {
    /* keep raw */
  }
  return { remotePath: remotePath.replace(/^\/+|\/+$/g, '') };
}

export function resolveGDriveConfig(
  profile: Partial<GDriveProfileSettings> | undefined,
  uri: string,
  env: NodeJS.ProcessEnv = process.env
): GDriveConfig {
  const parsed = parseGDriveLocation(uri);
  return {
    clientId: profile?.clientId || env.OPBS_GDRIVE_CLIENT_ID || '',
    clientSecret: profile?.clientSecret || env.OPBS_GDRIVE_CLIENT_SECRET || '',
    remotePath: parsed.remotePath || profile?.remotePath || '',
    refreshToken: profile?.refreshToken || env.OPBS_GDRIVE_REFRESH_TOKEN || '',
    account: profile?.account
  };
}

const GDRIVE_SCOPE = 'openid email https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface GDriveSignInResult {
  refreshToken: string;
  accessToken: string;
  account: string;
}

export async function signInGDrive(options: {
  clientId: string;
  clientSecret: string;
  openUrl: (url: string) => Promise<unknown> | unknown;
  authBase?: string;
  tokenBase?: string;
  userInfoUrl?: string;
}): Promise<GDriveSignInResult> {
  if (!options.clientId.trim()) throw new Error('Enter the Google OAuth client ID first');
  if (!options.clientSecret.trim()) throw new Error('Enter the Google OAuth client secret first');
  const authBase = (options.authBase ?? 'https://accounts.google.com').replace(/\/+$/, '');
  const tokenBase = (options.tokenBase ?? 'https://oauth2.googleapis.com').replace(/\/+$/, '');
  const result = await runOAuthLoopback({
    openUrl: options.openUrl,
    buildAuthUrl: (redirectUri, state, pkce) => {
      const params = new URLSearchParams({
        client_id: options.clientId.trim(),
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: GDRIVE_SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256'
      });
      return `${authBase}/o/oauth2/v2/auth?${params.toString()}`;
    }
  });
  const token = await postForm(`${tokenBase}/token`, {
    code: result.code,
    client_id: options.clientId.trim(),
    client_secret: options.clientSecret.trim(),
    redirect_uri: result.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: result.codeVerifier
  });
  if (!token?.refresh_token || !token?.access_token) {
    throw new Error('Google sign-in did not return a refresh token (the app must be a Desktop app OAuth client and use prompt=consent)');
  }
  let account = '';
  try {
    const me = await httpJson('GET', options.userInfoUrl ?? 'https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${token.access_token}` }
    });
    if (me.status >= 200 && me.status < 300) account = me.body?.email || me.body?.name || '';
  } catch {
    /* optional */
  }
  return { refreshToken: String(token.refresh_token), accessToken: String(token.access_token), account };
}

function joinPath(...parts: string[]): string {
  return parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

interface StreamResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  stream: http.IncomingMessage;
}

export class GDriveStore {
  private readonly config: GDriveConfig;
  private readonly apiBase: string;
  private readonly uploadBase: string;
  private readonly tokenBase: string;
  private readonly folderCache = new Map<string, string>();
  private accessToken: string;
  private accessTokenExpiresAt: number;

  constructor(options: { config: GDriveConfig; accessToken?: string }) {
    this.config = options.config;
    this.apiBase = (options.config.apiBase ?? 'https://www.googleapis.com').replace(/\/+$/, '');
    this.uploadBase = (options.config.uploadBase ?? 'https://www.googleapis.com').replace(/\/+$/, '');
    this.tokenBase = (options.config.tokenBase ?? 'https://oauth2.googleapis.com').replace(/\/+$/, '');
    this.accessToken = options.accessToken ?? '';
    this.accessTokenExpiresAt = options.accessToken ? Number.POSITIVE_INFINITY : 0;
  }

  private async getToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) return this.accessToken;
    if (!this.config.clientId || !this.config.clientSecret || !this.config.refreshToken) {
      throw new Error('Google Drive is not signed in (set client ID/secret and use Sign in, or OPBS_GDRIVE_CLIENT_ID / OPBS_GDRIVE_CLIENT_SECRET / OPBS_GDRIVE_REFRESH_TOKEN)');
    }
    const token = await postForm(`${this.tokenBase}/token`, {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      refresh_token: this.config.refreshToken,
      grant_type: 'refresh_token'
    });
    if (!token?.access_token) throw new Error('Google token refresh returned no access token');
    this.accessToken = String(token.access_token);
    this.accessTokenExpiresAt = Date.now() + Number(token.expires_in ?? 3600) * 1000;
    return this.accessToken;
  }

  private async authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    return { Authorization: `Bearer ${await this.getToken()}`, ...extra };
  }

  private async listChildren(parentId: string): Promise<Array<{ id: string; name: string; size: number; mimeType: string }>> {
    const out: Array<{ id: string; name: string; size: number; mimeType: string }> = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({
        q: `'${escapeQuery(parentId)}' in parents and trashed = false`,
        fields: 'nextPageToken,files(id,name,size,mimeType)',
        pageSize: '1000'
      });
      if (pageToken) params.set('pageToken', pageToken);
      const res = await httpJson('GET', `${this.apiBase}/drive/v3/files?${params.toString()}`, {
        headers: await this.authHeaders()
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Google Drive list failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
      }
      for (const f of Array.isArray(res.body?.files) ? res.body.files : []) {
        out.push({
          id: String(f.id ?? ''),
          name: String(f.name ?? ''),
          size: Number(f.size ?? 0),
          mimeType: String(f.mimeType ?? '')
        });
      }
      pageToken = typeof res.body?.nextPageToken === 'string' ? res.body.nextPageToken : '';
    } while (pageToken);
    return out;
  }

  private async findChild(parentId: string, name: string, folder: boolean): Promise<{ id: string; size: number } | null> {
    const items = await this.listChildren(parentId);
    const found = items.find((i) => i.name === name && (folder ? i.mimeType === FOLDER_MIME : i.mimeType !== FOLDER_MIME));
    return found ? { id: found.id, size: found.size } : null;
  }

  private async resolveFolder(pathValue: string, create: boolean): Promise<string | null> {
    const clean = joinPath(pathValue);
    if (!clean) return 'root';
    const cached = this.folderCache.get(clean);
    if (cached) return cached;
    const segments = clean.split('/');
    let parent = 'root';
    let current = '';
    for (const segment of segments) {
      const next = current ? `${current}/${segment}` : segment;
      const existingCache = this.folderCache.get(next);
      if (existingCache) {
        parent = existingCache;
        current = next;
        continue;
      }
      const found = await this.findChild(parent, segment, true);
      if (found) {
        this.folderCache.set(next, found.id);
        parent = found.id;
      } else if (create) {
        const res = await httpJson('POST', `${this.apiBase}/drive/v3/files`, {
          headers: { ...(await this.authHeaders()), 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: segment, mimeType: FOLDER_MIME, parents: [parent] })
        });
        if (res.status < 200 || res.status >= 300 || !res.body?.id) {
          throw new Error(`Google Drive folder create failed for ${next}: HTTP ${res.status} ${res.text.slice(0, 200)}`);
        }
        this.folderCache.set(next, String(res.body.id));
        parent = String(res.body.id);
      } else {
        return null;
      }
      current = next;
    }
    return parent;
  }

  private async resolveFile(key: string): Promise<{ id: string; size: number }> {
    const full = joinPath(this.config.remotePath, key);
    const slash = full.lastIndexOf('/');
    const parentPath = slash > 0 ? full.slice(0, slash) : this.config.remotePath;
    const name = slash >= 0 ? full.slice(slash + 1) : full;
    const parent = await this.resolveFolder(parentPath, false);
    if (!parent) throw new Error(`Google Drive file not found: ${key}`);
    const found = await this.findChild(parent, name, false);
    if (!found) throw new Error(`Google Drive file not found: ${key}`);
    return found;
  }

  private async deleteById(id: string): Promise<void> {
    const res = await httpJson('DELETE', `${this.apiBase}/drive/v3/files/${encodeURIComponent(id)}`, {
      headers: await this.authHeaders()
    });
    if (res.status !== 404 && (res.status < 200 || res.status >= 300)) {
      throw new Error(`Google Drive delete failed: HTTP ${res.status} ${res.text.slice(0, 200)}`);
    }
  }

  private async uploadStream(
    name: string,
    parentId: string,
    size: number,
    readChunk: (offset: number, length: number) => Promise<Buffer>
  ): Promise<void> {
    const existing = await this.findChild(parentId, name, false);
    const initHeaders = await this.authHeaders({
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/octet-stream',
      'X-Upload-Content-Length': String(size)
    });
    const init = await httpRequest('POST', `${this.uploadBase}/upload/drive/v3/files?uploadType=resumable&fields=id,size`, {
      headers: initHeaders,
      body: JSON.stringify({ name, parents: [parentId] })
    });
    const location = init.headers.location;
    if (init.status < 200 || init.status >= 300 || !location) {
      throw new Error(`Google Drive upload init for ${name} failed: HTTP ${init.status} ${init.buffer.toString('utf8').slice(0, 200)}`);
    }
    const sessionUrl = String(location);
    if (size === 0) {
      const res = await httpRequest('PUT', sessionUrl, {
        headers: await this.authHeaders({ 'Content-Length': '0', 'Content-Range': 'bytes */0' })
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Google Drive empty upload for ${name} failed: HTTP ${res.status}`);
      }
    } else {
      const chunkSize = 4 * 1024 * 1024;
      for (let offset = 0; offset < size; offset += chunkSize) {
        const len = Math.min(chunkSize, size - offset);
        const data = await readChunk(offset, len);
        const res = await httpRequest('PUT', sessionUrl, {
          headers: await this.authHeaders({
            'Content-Range': `bytes ${offset}-${offset + data.length - 1}/${size}`,
            'Content-Type': 'application/octet-stream'
          }),
          body: data
        });
        // 308 Resume Incomplete means the chunk was accepted; 200/201 final.
        if (res.status !== 308 && (res.status < 200 || res.status >= 300)) {
          throw new Error(`Google Drive upload chunk failed for ${name}: HTTP ${res.status} ${res.buffer.toString('utf8').slice(0, 200)}`);
        }
      }
    }
    if (existing) {
      try {
        await this.deleteById(existing.id);
      } catch {
        /* old copy left if delete fails; new copy is already complete */
      }
    }
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = joinPath(this.config.remotePath, key);
    const slash = full.lastIndexOf('/');
    const parentPath = slash > 0 ? full.slice(0, slash) : this.config.remotePath;
    const name = slash >= 0 ? full.slice(slash + 1) : full;
    const parent = await this.resolveFolder(parentPath, true);
    if (!parent) throw new Error('Google Drive parent folder unavailable');
    await this.uploadStream(name, parent, data.length, async (offset, len) => data.subarray(offset, offset + len));
  }

  async uploadFile(localPath: string, key: string): Promise<void> {
    const full = joinPath(this.config.remotePath, key);
    const slash = full.lastIndexOf('/');
    const parentPath = slash > 0 ? full.slice(0, slash) : this.config.remotePath;
    const name = slash >= 0 ? full.slice(slash + 1) : full;
    const size = fs.statSync(localPath).size;
    const parent = await this.resolveFolder(parentPath, true);
    if (!parent) throw new Error('Google Drive parent folder unavailable');
    const handle = await fs.promises.open(localPath, 'r');
    try {
      await this.uploadStream(name, parent, size, async (offset, len) => {
        const buf = Buffer.alloc(len);
        const { bytesRead } = await handle.read(buf, 0, len, offset);
        return buf.subarray(0, bytesRead);
      });
    } finally {
      await handle.close();
    }
  }

  private openStream(url: string, headers: Record<string, string>): Promise<StreamResponse> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(url);
      const mod = parsed.protocol === 'https:' ? https : http;
      const req = mod.request(
        {
          method: 'GET',
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80,
          path: parsed.pathname + parsed.search,
          headers
        },
        (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers, stream: res })
      );
      req.on('error', reject);
      req.setTimeout(300_000, () => req.destroy(new Error('Google Drive request timed out')));
      req.end();
    });
  }

  private async contentStream(id: string, extra: Record<string, string> = {}): Promise<StreamResponse> {
    let url = `${this.apiBase}/drive/v3/files/${encodeURIComponent(id)}?alt=media`;
    let headers = await this.authHeaders(extra);
    for (let i = 0; i < 6; i++) {
      const res = await this.openStream(url, headers);
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
        res.stream.resume();
        const next = new URL(String(res.headers.location), url);
        if (next.host !== new URL(url).host) {
          headers = { ...headers };
          delete headers.Authorization;
        }
        url = next.toString();
        continue;
      }
      return res;
    }
    throw new Error('Google Drive download redirected too many times');
  }

  async getRange(key: string, offset: number, length: number): Promise<Buffer> {
    if (length <= 0) return Buffer.alloc(0);
    const file = await this.resolveFile(key);
    const res = await this.contentStream(file.id, { Range: `bytes=${offset}-${offset + length - 1}` });
    const chunks: Buffer[] = [];
    for await (const chunk of res.stream) chunks.push(Buffer.from(chunk));
    const buf = Buffer.concat(chunks);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Google Drive GET range ${key} failed: HTTP ${res.status} ${buf.toString('utf8').slice(0, 200)}`);
    }
    return res.status === 206 ? buf.subarray(0, length) : buf.subarray(offset, offset + length);
  }

  async get(key: string): Promise<Buffer> {
    const file = await this.resolveFile(key);
    const res = await this.contentStream(file.id);
    const chunks: Buffer[] = [];
    for await (const chunk of res.stream) chunks.push(Buffer.from(chunk));
    const buf = Buffer.concat(chunks);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Google Drive GET ${key} failed: HTTP ${res.status} ${buf.toString('utf8').slice(0, 200)}`);
    }
    return buf;
  }

  async downloadFile(key: string, destPath: string, onProgress?: (bytes: number) => void): Promise<void> {
    const file = await this.resolveFile(key);
    const res = await this.contentStream(file.id);
    if (res.status !== 200 && res.status !== 206) {
      const chunks: Buffer[] = [];
      for await (const c of res.stream) chunks.push(Buffer.from(c));
      throw new Error(`Google Drive download ${key} failed: HTTP ${res.status} ${Buffer.concat(chunks).toString('utf8').slice(0, 200)}`);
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
    let file: { id: string; size: number };
    try {
      file = await this.resolveFile(key);
    } catch (error) {
      if (error instanceof Error && /file not found/.test(error.message)) return;
      throw error;
    }
    await this.deleteById(file.id);
  }

  async list(prefix?: string): Promise<string[]> {
    return (await this.listWithMeta(prefix)).map((item) => item.key);
  }

  async listWithMeta(prefix?: string): Promise<Array<{ key: string; size: number }>> {
    const root = await this.resolveFolder(this.config.remotePath, false);
    if (!root) return [];
    const out: Array<{ key: string; size: number }> = [];
    await this.listFolder(root, '', out, 0);
    let effectivePrefix = prefix ?? '';
    const base = this.config.remotePath;
    if (base && effectivePrefix.startsWith(base + '/')) effectivePrefix = effectivePrefix.slice(base.length + 1);
    return (effectivePrefix ? out.filter((i) => i.key.startsWith(effectivePrefix)) : out).sort((a, b) =>
      a.key.localeCompare(b.key)
    );
  }

  private async listFolder(folderId: string, keyPrefix: string, out: Array<{ key: string; size: number }>, depth: number): Promise<void> {
    if (depth > 16) return;
    for (const item of await this.listChildren(folderId)) {
      if (!item.name) continue;
      const key = keyPrefix ? `${keyPrefix}/${item.name}` : item.name;
      if (item.mimeType === FOLDER_MIME) await this.listFolder(item.id, key, out, depth + 1);
      else out.push({ key, size: item.size });
    }
  }

  resolveKey(key: string): string {
    return joinPath(this.config.remotePath, key);
  }
}
