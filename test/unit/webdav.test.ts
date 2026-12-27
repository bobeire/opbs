import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  WebDavStore,
  parseWebDavLocation,
  resolveWebDavConfig
} from '../../src/main/utils/webdav';
import { cloudStoreFromLocation } from '../../src/main/utils/cloud-store';
import { isNonFilesystemLocation } from '../../src/main/utils/location';

interface DavFile {
  data: Buffer;
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function createDavServer(): { server: http.Server; port: number; close: () => Promise<void> } {
  const files = new Map<string, DavFile>();
  const dirs = new Set<string>(['']);
  const auth = 'Basic ' + Buffer.from('alice:app-password').toString('base64');

  const normalize = (pathname: string): string => {
    try {
      return decodeURIComponent(pathname);
    } catch {
      return pathname;
    }
  };
  const parentOf = (p: string): string => p.replace(/\/+$/, '').split('/').slice(0, -1).join('/');
  const hrefFor = (p: string, collection: boolean): string => {
    const encoded = p
      .split('/')
      .filter(Boolean)
      .map(encodeURIComponent)
      .join('/');
    return `/${encoded}${collection && encoded ? '/' : encoded ? '' : '/'}`;
  };
  const isDir = (p: string): boolean => dirs.has(p);

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.from(c)));
    req.on('end', () => {
      if (req.headers.authorization !== auth) {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="dav"' });
        res.end('unauthorized');
        return;
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rawPath = url.pathname.replace(/\/+$/, '') || '/';
      const p = normalize(rawPath === '/' ? '' : rawPath);
      const method = req.method ?? 'GET';
      if (method === 'MKCOL') {
        if (isDir(p) || files.has(p)) {
          res.writeHead(405);
          res.end();
          return;
        }
        if (p && !isDir(parentOf(p))) {
          res.writeHead(409);
          res.end();
          return;
        }
        dirs.add(p);
        res.writeHead(201);
        res.end();
        return;
      }
      if (method === 'PUT') {
        if (p && !isDir(parentOf(p))) {
          res.writeHead(409);
          res.end();
          return;
        }
        files.set(p, { data: Buffer.concat(chunks) });
        res.writeHead(201);
        res.end();
        return;
      }
      if (method === 'GET') {
        const file = files.get(p);
        if (!file) {
          res.writeHead(404);
          res.end('missing');
          return;
        }
        const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''));
        if (range) {
          const start = Number(range[1]);
          const end = Math.min(Number(range[2]), file.data.length - 1);
          const part = file.data.subarray(start, end + 1);
          res.writeHead(206, { 'Content-Length': String(part.length) });
          res.end(part);
        } else {
          res.writeHead(200, { 'Content-Length': String(file.data.length) });
          res.end(file.data);
        }
        return;
      }
      if (method === 'DELETE') {
        if (!files.delete(p)) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }
      if (method === 'PROPFIND') {
        if (!isDir(p)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const entries: string[] = [];
        const selfHref = hrefFor(p, true);
        entries.push(
          `<D:response><D:href>${xmlEscape(selfHref)}</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
        );
        const prefix = p ? `${p}/` : '';
        for (const dir of [...dirs].sort()) {
          if (dir === p || !dir.startsWith(prefix) || dir.slice(prefix.length).includes('/')) continue;
          entries.push(
            `<D:response><D:href>${xmlEscape(hrefFor(dir, true))}</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
          );
        }
        for (const [filePath, file] of [...files.entries()].sort()) {
          if (!filePath.startsWith(prefix) || filePath.slice(prefix.length).includes('/')) continue;
          entries.push(
            `<D:response><D:href>${xmlEscape(hrefFor(filePath, false))}</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>${file.data.length}</D:getcontentlength></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
          );
        }
        const xml = `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${entries.join('')}</D:multistatus>`;
        res.writeHead(207, { 'Content-Type': 'application/xml' });
        res.end(xml);
        return;
      }
      res.writeHead(405);
      res.end();
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({
        server,
        port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          })
      });
    });
  }) as unknown as { server: http.Server; port: number; close: () => Promise<void> };
}

describe('WebDAV location parsing and config resolution', () => {
  it('parses webdav:// and webdavs:// URIs with defaults and explicit ports', () => {
    expect(parseWebDavLocation('webdav://alice:pw@host:8080/dav/files/alice')).toEqual({
      scheme: 'webdav',
      host: 'host',
      port: 8080,
      username: 'alice',
      password: 'pw',
      remotePath: 'dav/files/alice'
    });
    expect(parseWebDavLocation('webdavs://host/backups')).toMatchObject({
      scheme: 'webdavs',
      port: 443,
      username: '',
      remotePath: 'backups'
    });
    expect(() => parseWebDavLocation('http://host/path')).toThrow(/Not a WebDAV location/);
    expect(() => parseWebDavLocation('webdavs:///path')).toThrow(/missing a host/);
  });

  it('falls back to the profile and WEBDAV_* environment variables', () => {
    const config = resolveWebDavConfig(
      { host: 'dav.example', port: 8443, secure: true, username: 'profile-user', password: 'profile-pw', remotePath: 'fallback' },
      'webdavs://dav.example',
      {}
    );
    expect(config).toMatchObject({
      scheme: 'webdavs',
      host: 'dav.example',
      port: 8443,
      username: 'profile-user',
      password: 'profile-pw',
      remotePath: 'fallback'
    });

    expect(
      resolveWebDavConfig(undefined, 'webdav://dav.example/path', {
        WEBDAV_USER: 'env-user',
        WEBDAV_PASSWORD: 'env-pw'
      })
    ).toMatchObject({ scheme: 'webdav', port: 80, username: 'env-user', password: 'env-pw', remotePath: 'path' });
  });

  it('classifies WebDAV URIs as non-filesystem and builds a store from the cloud-store factory', () => {
    expect(isNonFilesystemLocation('webdav://host/path')).toBe(true);
    expect(isNonFilesystemLocation('webdavs://host/path')).toBe(true);
    const store = cloudStoreFromLocation('webdavs://host/backups', {
      webdavProfile: { username: 'alice', password: 'pw' }
    });
    expect(store).toBeInstanceOf(WebDavStore);
    expect(() => cloudStoreFromLocation('webdavs://host/backups', {})).toThrow(/credentials are required/);
  });
});

describe('WebDavStore against a local WebDAV server', () => {
  let dav: { server: http.Server; port: number; close: () => Promise<void> };
  let store: WebDavStore;
  let tmpDir: string;

  beforeAll(async () => {
    dav = await createDavServer();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-webdav-test-'));
    store = new WebDavStore({
      config: {
        scheme: 'webdav',
        host: '127.0.0.1',
        port: dav.port,
        username: 'alice',
        password: 'app-password',
        remotePath: 'backups'
      }
    });
  });

  afterAll(async () => {
    await dav.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('lists an absent remote directory as empty', async () => {
    expect(await store.listWithMeta()).toEqual([]);
  });

  it('creates directories, uploads buffers and streamed files, lists, reads ranges and deletes', async () => {
    const data = Buffer.from('0123456789abcdef');
    await store.put('one.bin', data);

    // Streamed upload into a subdirectory (MKCOL parents first).
    const localUpload = path.join(tmpDir, 'upload.bin');
    const uploaded = Buffer.alloc(8192, 0x5a);
    fs.writeFileSync(localUpload, uploaded);
    await store.uploadFile(localUpload, 'nested/hello world & more.bin');

    const listed = await store.listWithMeta();
    expect(listed).toEqual([
      { key: 'nested/hello world & more.bin', size: 8192 },
      { key: 'one.bin', size: 16 }
    ]);
    expect(await store.list('nested/')).toEqual(['nested/hello world & more.bin']);
    expect(store.resolveKey('nested/x')).toBe('backups/nested/x');

    expect(await store.get('one.bin')).toEqual(data);
    expect(await store.getRange('one.bin', 4, 6)).toEqual(Buffer.from('456789'));

    const dest = path.join(tmpDir, 'download.bin');
    const progress: number[] = [];
    await store.downloadFile('nested/hello world & more.bin', dest, (n) => progress.push(n));
    expect(fs.readFileSync(dest).equals(uploaded)).toBe(true);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toBe(8192);

    await store.delete('one.bin');
    expect(await store.list()).toEqual(['nested/hello world & more.bin']);
    // Deleting a missing key is idempotent.
    await store.delete('one.bin');
  });

  it('reports authentication failures cleanly', async () => {
    const wrong = new WebDavStore({
      config: {
        scheme: 'webdav',
        host: '127.0.0.1',
        port: dav.port,
        username: 'alice',
        password: 'wrong',
        remotePath: 'backups'
      }
    });
    await expect(wrong.listWithMeta()).rejects.toThrow(/HTTP 401/);
    await expect(wrong.get('one.bin')).rejects.toThrow(/HTTP 401/);
  });
});
