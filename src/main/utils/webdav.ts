import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';

/**
 * WebDAV destination support (webdav:// / webdavs://).
 *
 * Implements the S3Store/SftpStore-compatible object API used by backup
 * download/upload, restore staging, retention/prune, store and compact:
 * put/uploadFile/get/getRange/downloadFile/delete/list/listWithMeta/resolveKey.
 *
 * Uses only Node's http/https modules (no dependency) and Basic auth (app
 * passwords are the normal setup on Nextcloud/ownCloud/pCloud/NAS). Directory
 * creation uses MKCOL; listings parse the DAV multistatus XML with tolerant
 * namespace/regex handling.
 */

export interface WebDavConfig {
  scheme: 'webdav' | 'webdavs';
  host: string;
  port: number;
  username: string;
  password?: string;
  /** Directory on the server where images live (mirrors an S3 prefix). */
  remotePath: string;
}

export interface WebDavProfileSettings {
  host: string;
  port: number;
  username: string;
  password: string;
  remotePath: string;
  secure: boolean;
}

export interface ParsedWebDavLocation {
  scheme: 'webdav' | 'webdavs';
  host: string;
  port: number;
  username: string;
  password?: string;
  remotePath: string;
}

function defaultPort(scheme: 'webdav' | 'webdavs'): number {
  return scheme === 'webdavs' ? 443 : 80;
}

/** Parse a `webdav://` or `webdavs://[user[:pass]@]host[:port][/path]` URI. */
export function parseWebDavLocation(uri: string): ParsedWebDavLocation {
  const trimmed = uri.trim();
  const match = trimmed.match(/^(webdav|webdavs):\/\/(.*)$/i);
  if (!match) throw new Error(`Not a WebDAV location: ${uri}`);
  const scheme = (match[1].toLowerCase() === 'webdavs' ? 'webdavs' : 'webdav') as 'webdav' | 'webdavs';
  const rest = match[2];
  let auth = '';
  let hostPortPath = rest;
  const at = rest.lastIndexOf('@');
  if (at !== -1) {
    auth = rest.slice(0, at);
    hostPortPath = rest.slice(at + 1);
  }
  let username = '';
  let password: string | undefined;
  if (auth) {
    const colon = auth.indexOf(':');
    username = decodeURIComponent(colon === -1 ? auth : auth.slice(0, colon));
    if (colon !== -1) password = decodeURIComponent(auth.slice(colon + 1));
  }
  const slash = hostPortPath.indexOf('/');
  const hostPort = slash === -1 ? hostPortPath : hostPortPath.slice(0, slash);
  const remotePath = slash === -1 ? '' : decodeURIComponent(hostPortPath.slice(slash + 1));
  let host = hostPort;
  let port = defaultPort(scheme);
  const bracket = hostPort.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (bracket) {
    host = bracket[1];
    if (bracket[2]) port = Number(bracket[2]);
  } else {
    const colon = hostPort.lastIndexOf(':');
    if (colon !== -1) {
      host = hostPort.slice(0, colon);
      port = Number(hostPort.slice(colon + 1));
    }
  }
  if (!host) throw new Error(`WebDAV location is missing a host: ${uri}`);
  return { scheme, host, port, username, password, remotePath: remotePath.replace(/\/+$/, '') };
}

/**
 * Build a WebDavConfig from a destination URI and the saved cloud profile,
 * falling back to `WEBDAV_USER` / `WEBDAV_PASSWORD` environment variables.
 * The URI wins for scheme/host/port/user/path; the profile fills credentials,
 * port and a fallback remote path.
 */
export function resolveWebDavConfig(
  profile: Partial<WebDavConfig> | Partial<WebDavProfileSettings> | undefined,
  uri: string,
  env: NodeJS.ProcessEnv = process.env
): WebDavConfig {
  const parsed = parseWebDavLocation(uri);
  const p = profile as Partial<WebDavConfig> & Partial<WebDavProfileSettings> | undefined;
  const profileScheme = p?.scheme ?? (p?.secure === true ? 'webdavs' : p?.secure === false ? 'webdav' : undefined);
  const scheme = parsed.scheme;
  const port =
    parsed.port !== defaultPort(parsed.scheme)
      ? parsed.port
      : profileScheme === scheme
        ? p?.port || defaultPort(parsed.scheme)
        : defaultPort(parsed.scheme);
  const username = parsed.username || p?.username || env.WEBDAV_USER || '';
  const password = parsed.password || p?.password || env.WEBDAV_PASSWORD || undefined;
  return {
    scheme,
    host: parsed.host || p?.host || '',
    port,
    username,
    password,
    remotePath: parsed.remotePath || p?.remotePath || ''
  };
}

function encodePath(pathValue: string): string {
  return pathValue
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function joinKey(...parts: string[]): string {
  return parts
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter((part) => part.length > 0)
    .join('/');
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

interface DavEntry {
  key: string;
  size: number;
}

/**
 * Minimal WebDAV store. The HTTP request function is injectable for offline
 * tests; the default uses Node's http/https modules with optional Basic auth.
 */
export class WebDavStore {
  private readonly config: WebDavConfig;
  private readonly basePath: string;
  private readonly authHeader: string | undefined;
  private readonly createdDirs = new Set<string>();

  constructor(options: { config: WebDavConfig }) {
    this.config = options.config;
    this.basePath = joinKey(options.config.remotePath);
    if (options.config.username) {
      const token = Buffer.from(
        `${options.config.username}:${options.config.password ?? ''}`,
        'utf8'
      ).toString('base64');
      this.authHeader = `Basic ${token}`;
    }
  }

  private origin(): string {
    const host = this.config.host.includes(':') && !this.config.host.startsWith('[')
      ? `[${this.config.host}]`
      : this.config.host;
    const standardPort = defaultPort(this.config.scheme);
    const portPart =
      this.config.port && this.config.port !== standardPort ? `:${this.config.port}` : '';
    return `${this.config.scheme === 'webdavs' ? 'https' : 'http'}://${host}${portPart}`;
  }

  /** URL path for a store key (relative to remotePath). */
  private keyPath(key: string): string {
    return '/' + joinKey(this.basePath, key);
  }

  private pathToUrl(pathValue: string): URL {
    const encoded = encodePath(pathValue);
    return new URL(`${this.origin()}/${encoded}`);
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      ...(this.authHeader ? { Authorization: this.authHeader } : {}),
      'User-Agent': 'OPBS-WebDAV/1.0',
      ...extra
    };
  }

  private requestBuffer(
    method: string,
    url: URL,
    options: { headers?: Record<string, string>; body?: Buffer; timeoutMs?: number } = {}
  ): Promise<HttpResponse> {
    return new Promise((resolve, reject) => {
      const mod = url.protocol === 'https:' ? https : http;
      const req = mod.request(
        url,
        { method, headers: this.headers(options.headers) },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks)
            })
          );
          res.on('error', reject);
        }
      );
      req.on('error', reject);
      req.setTimeout(options.timeoutMs ?? 120_000, () => {
        req.destroy(new Error(`WebDAV ${method} ${url.pathname} timed out`));
      });
      if (options.body) req.end(options.body);
      else req.end();
    });
  }

  private async ensureDirs(pathValue: string): Promise<void> {
    const dir = joinKey(pathValue);
    if (!dir) return;
    const parts = dir.split('/');
    let current = '';
    for (const part of parts) {
      const next = current ? `${current}/${part}` : part;
      if (!this.createdDirs.has(next)) {
        const res = await this.requestBuffer('MKCOL', this.pathToUrl(next), {
          headers: { 'Content-Length': '0' }
        });
        // 201 created, 405 already exists, 301/302 redirect to existing dir.
        if (![200, 201, 204, 301, 302, 405].includes(res.status)) {
          throw new Error(
            `WebDAV MKCOL ${next} failed: HTTP ${res.status} ${res.body.toString('utf8').slice(0, 200)}`
          );
        }
        this.createdDirs.add(next);
      }
      current = next;
    }
  }

  private async ensureParent(key: string): Promise<void> {
    await this.ensureDirs(this.basePath);
    const full = joinKey(this.basePath, key);
    const slash = full.lastIndexOf('/');
    if (slash > 0) await this.ensureDirs(full.slice(0, slash));
  }

  private assertOk(res: HttpResponse, what: string, ok: number[] = [200, 201, 204]): void {
    if (!ok.includes(res.status)) {
      const detail = res.body.toString('utf8').slice(0, 240);
      throw new Error(`WebDAV ${what} failed: HTTP ${res.status}${detail ? ' ' + detail : ''}`);
    }
  }

  /** Upload a Buffer to key. */
  async put(key: string, data: Buffer): Promise<void> {
    await this.ensureParent(key);
    const res = await this.requestBuffer('PUT', this.pathToUrl(this.keyPath(key)), {
      headers: { 'Content-Length': String(data.length) },
      body: data
    });
    this.assertOk(res, `PUT ${key}`, [200, 201, 204]);
  }

  /** Stream a local file to key (used for large image uploads). */
  async uploadFile(localPath: string, key: string): Promise<void> {
    await this.ensureParent(key);
    const size = fs.statSync(localPath).size;
    const url = this.pathToUrl(this.keyPath(key));
    await new Promise<void>((resolve, reject) => {
      const mod = url.protocol === 'https:' ? https : http;
      const req = mod.request(
        url,
        {
          method: 'PUT',
          headers: this.headers({
            'Content-Length': String(size),
            'Content-Type': 'application/octet-stream'
          })
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () => {
            const status = res.statusCode ?? 0;
            if ([200, 201, 204].includes(status)) resolve();
            else {
              const detail = Buffer.concat(chunks).toString('utf8').slice(0, 240);
              reject(new Error(`WebDAV PUT ${key} failed: HTTP ${status}${detail ? ' ' + detail : ''}`));
            }
          });
          res.on('error', reject);
        }
      );
      req.on('error', reject);
      req.setTimeout(300_000, () => req.destroy(new Error(`WebDAV PUT ${key} timed out`)));
      const stream = fs.createReadStream(localPath);
      stream.on('error', (err) => req.destroy(err));
      stream.pipe(req);
    });
  }

  /** Download the object at key into memory. */
  async get(key: string): Promise<Buffer> {
    const res = await this.requestBuffer('GET', this.pathToUrl(this.keyPath(key)));
    this.assertOk(res, `GET ${key}`, [200]);
    return res.body;
  }

  /** Download a byte range of an object. */
  async getRange(key: string, offset: number, length: number): Promise<Buffer> {
    if (length <= 0) return Buffer.alloc(0);
    const res = await this.requestBuffer('GET', this.pathToUrl(this.keyPath(key)), {
      headers: { Range: `bytes=${offset}-${offset + length - 1}` }
    });
    if (res.status === 206) return res.body.subarray(0, length);
    if (res.status === 200) return res.body.subarray(offset, offset + length);
    const detail = res.body.toString('utf8').slice(0, 240);
    throw new Error(`WebDAV RANGE GET ${key} failed: HTTP ${res.status}${detail ? ' ' + detail : ''}`);
  }

  /**
   * Stream an object to a local file without buffering the whole image, used
   * when restoring/compacting from a WebDAV destination.
   */
  async downloadFile(key: string, destPath: string, onProgress?: (bytes: number) => void): Promise<void> {
    const url = this.pathToUrl(this.keyPath(key));
    await new Promise<void>((resolve, reject) => {
      const mod = url.protocol === 'https:' ? https : http;
      const req = mod.request(url, { method: 'GET', headers: this.headers() }, (res) => {
        const status = res.statusCode ?? 0;
        if (status !== 200 && status !== 206) {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () =>
            reject(
              new Error(
                `WebDAV GET ${key} failed: HTTP ${status} ${Buffer.concat(chunks).toString('utf8').slice(0, 240)}`
              )
            )
          );
          res.on('error', reject);
          return;
        }
        const ws = fs.createWriteStream(destPath);
        let written = 0;
        res.on('data', (c: Buffer) => {
          written += c.length;
          onProgress?.(written);
        });
        res.on('error', (err) => {
          ws.destroy();
          reject(err);
        });
        ws.on('error', (err) => {
          res.destroy();
          reject(err);
        });
        ws.on('finish', () => resolve());
        res.pipe(ws);
      });
      req.on('error', reject);
      req.setTimeout(300_000, () => req.destroy(new Error(`WebDAV GET ${key} timed out`)));
      req.end();
    });
  }

  /** Delete the object at key. */
  async delete(key: string): Promise<void> {
    const res = await this.requestBuffer('DELETE', this.pathToUrl(this.keyPath(key)));
    if (res.status === 404) return;
    this.assertOk(res, `DELETE ${key}`, [200, 202, 204]);
  }

  /** List object keys under the remote path. */
  async list(prefix?: string): Promise<string[]> {
    const items = await this.listWithMeta(prefix);
    return items.map((i) => i.key);
  }

  /** List files recursively under the remote path with their sizes. */
  async listWithMeta(prefix?: string): Promise<DavEntry[]> {
    const items: DavEntry[] = [];
    const rootPath = this.basePath;
    const rootRes = await this.propfind(rootPath);
    if (rootRes.status === 404) return [];
    if (rootRes.status !== 207 && rootRes.status !== 200) {
      const detail = rootRes.body.toString('utf8').slice(0, 240);
      throw new Error(`WebDAV PROPFIND ${rootPath || '/'} failed: HTTP ${rootRes.status}${detail ? ' ' + detail : ''}`);
    }
    await this.collectEntries(rootPath, rootRes.body, items, 0);
    let effectivePrefix = prefix ?? '';
    const basePrefix = rootPath ? `${rootPath}/` : '';
    if (rootPath && effectivePrefix.startsWith(basePrefix)) {
      effectivePrefix = effectivePrefix.slice(basePrefix.length);
    }
    items.sort((a, b) => a.key.localeCompare(b.key));
    return effectivePrefix ? items.filter((item) => item.key.startsWith(effectivePrefix)) : items;
  }

  private propfind(pathValue: string): Promise<HttpResponse> {
    const body = Buffer.from(
      '<?xml version="1.0" encoding="utf-8"?>' +
        '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>',
      'utf8'
    );
    return this.requestBuffer('PROPFIND', this.pathToUrl(pathValue), {
      headers: {
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Length': String(body.length)
      },
      body
    });
  }

  private async collectEntries(
    dirPath: string,
    xmlBuffer: Buffer,
    out: DavEntry[],
    depth: number
  ): Promise<void> {
    if (depth > 16) return;
    const xml = xmlBuffer.toString('utf8');
    const responseRegex = /<(?:[A-Za-z0-9_-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?response>/gi;
    const selfPath = joinKey(dirPath);
    const subdirs: string[] = [];
    for (const match of xml.matchAll(responseRegex)) {
      const block = match[1];
      const hrefMatch = /<(?:[A-Za-z0-9_-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?href>/i.exec(block);
      if (!hrefMatch) continue;
      const hrefRaw = decodeXmlEntities(hrefMatch[1].trim());
      let pathname = hrefRaw;
      if (/^https?:\/\//i.test(hrefRaw)) {
        try {
          pathname = new URL(hrefRaw).pathname;
        } catch {
          continue;
        }
      }
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        decoded = pathname;
      }
      const rel = joinKey(decoded);
      if (rel === selfPath) continue;
      const isCollection = /<(?:[A-Za-z0-9_-]+:)?collection\b/i.test(block) || /\/$/.test(hrefRaw);
      if (isCollection) {
        if (rel.startsWith(joinKey(selfPath) + '/') || !selfPath) subdirs.push(rel);
        continue;
      }
      if (selfPath) {
        if (!rel.startsWith(selfPath + '/')) continue;
        const root = joinKey(this.basePath);
        const key = root ? (rel.startsWith(root + '/') ? rel.slice(root.length + 1) : rel.slice(selfPath.length + 1)) : rel;
        out.push({
          key,
          size: Number(/<(?:[A-Za-z0-9_-]+:)?getcontentlength\b[^>]*>\s*(\d+)/i.exec(block)?.[1] ?? 0)
        });
      } else {
        out.push({
          key: rel,
          size: Number(/<(?:[A-Za-z0-9_-]+:)?getcontentlength\b[^>]*>\s*(\d+)/i.exec(block)?.[1] ?? 0)
        });
      }
    }
    for (const sub of subdirs) {
      try {
        const res = await this.propfind(sub);
        if (res.status === 207 || res.status === 200) {
          await this.collectEntries(sub, res.body, out, depth + 1);
        }
      } catch {
        /* skip unreadable subdirectories; the file list is still useful */
      }
    }
  }

  /** The resolved remote path for an object key. */
  resolveKey(key: string): string {
    return joinKey(this.basePath, key);
  }
}
