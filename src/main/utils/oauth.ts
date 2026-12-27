import * as crypto from 'crypto';
import * as http from 'http';
import * as https from 'https';

/**
 * OAuth 2.0 desktop helpers: PKCE, a one-shot loopback redirect listener and
 * JSON/form POSTs. Provider modules supply the authorize/token endpoints and
 * parameters; no provider credentials are embedded here.
 */

export interface PkcePair {
  verifier: string;
  challenge: string;
}

export function createPkce(): PkcePair {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export interface LoopbackAuthResult {
  code: string;
  state: string;
  redirectUri: string;
  codeVerifier: string;
  codeChallenge: string;
}

const SUCCESS_HTML =
  '<!doctype html><meta charset="utf-8"><title>OPBS signed in</title>' +
  '<body style="font-family:system-ui;padding:2rem"><h2>OPBS - sign-in complete</h2>' +
  '<p>You can close this tab and return to OPBS.</p></body>';
const FAILURE_HTML =
  '<!doctype html><meta charset="utf-8"><title>OPBS sign-in failed</title>' +
  '<body style="font-family:system-ui;padding:2rem"><h2>OPBS - sign-in failed</h2>' +
  '<p>You can close this tab and return to OPBS.</p></body>';

/**
 * Run an Authorization Code + PKCE sign-in through a loopback HTTP listener.
 * `openUrl` opens the built authorize URL in the user's browser (normally
 * Electron's shell.openExternal).
 */
export async function runOAuthLoopback(options: {
  openUrl: (url: string) => Promise<unknown> | unknown;
  buildAuthUrl: (redirectUri: string, state: string, pkce: PkcePair) => string;
  timeoutMs?: number;
}): Promise<LoopbackAuthResult> {
  const pkce = createPkce();
  const state = crypto.randomBytes(16).toString('hex');
  let server: http.Server | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<LoopbackAuthResult>((resolve, reject) => {
      let settled = false;
      const finish = (error: Error | null, value?: LoopbackAuthResult): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        res?.end();
        server?.close();
        if (error) reject(error);
        else resolve(value!);
      };
      let res: http.ServerResponse | undefined;
      server = http.createServer((req, reply) => {
        res = reply;
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname !== '/callback') {
          reply.writeHead(404).end('Not found');
          return;
        }
        const oauthError = url.searchParams.get('error');
        const code = url.searchParams.get('code') ?? '';
        const gotState = url.searchParams.get('state') ?? '';
        if (oauthError) {
          reply.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(FAILURE_HTML);
          finish(new Error(`Sign-in was denied or failed: ${oauthError} ${url.searchParams.get('error_description') ?? ''}`.trim()));
          return;
        }
        if (!code || gotState !== state) {
          reply.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(FAILURE_HTML);
          finish(new Error('Sign-in callback was missing the authorization code or state did not match'));
          return;
        }
        const redirectUri = `http://127.0.0.1:${port}/callback`;
        reply.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(SUCCESS_HTML);
        finish(null, { code, state: gotState, redirectUri, codeVerifier: pkce.verifier, codeChallenge: pkce.challenge });
      });
      let port = 0;
      server.on('error', (err) => finish(err));
      server.listen(0, '127.0.0.1', () => {
        const address = server!.address();
        if (typeof address !== 'object' || !address) {
          finish(new Error('Could not start the OAuth loopback listener'));
          return;
        }
        port = address.port;
        const redirectUri = `http://127.0.0.1:${port}/callback`;
        const authUrl = options.buildAuthUrl(redirectUri, state, pkce);
        Promise.resolve(options.openUrl(authUrl)).catch((err) => {
          finish(err instanceof Error ? err : new Error(String(err)));
        });
      });
      timer = setTimeout(() => finish(new Error('Sign-in timed out waiting for the browser callback')), options.timeoutMs ?? 300_000);
      timer.unref?.();
    });
  } finally {
    if (timer) clearTimeout(timer);
    server?.close();
  }
}

export interface HttpJsonResponse {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  text: string;
}

/** HTTP request returning the response body as text/JSON (no redirect following). */
export function httpRequest(
  method: string,
  url: string,
  options: {
    headers?: Record<string, string>;
    body?: Buffer | string;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; buffer: Buffer }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const mod = parsed.protocol === 'https:' ? https : http;
    const body = options.body === undefined ? undefined : Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body, 'utf8');
    const headers = {
      ...(options.headers ?? {}),
      ...(body ? { 'Content-Length': String(body.length) } : {})
    };
    const req = mod.request(
      {
        method,
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80,
        path: parsed.pathname + parsed.search,
        headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, buffer: Buffer.concat(chunks) }));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.setTimeout(options.timeoutMs ?? 120_000, () => req.destroy(new Error(`HTTP ${method} ${parsed.host} timed out`)));
    if (body) req.end(body);
    else req.end();
  });
}

export async function httpJson(
  method: string,
  url: string,
  options: { headers?: Record<string, string>; body?: Buffer | string; timeoutMs?: number } = {}
): Promise<HttpJsonResponse> {
  const res = await httpRequest(method, url, options);
  const text = res.buffer.toString('utf8');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, body, text };
}

/** POST application/x-www-form-urlencoded and parse JSON; throws on non-2xx. */
export async function postForm(
  url: string,
  fields: Record<string, string | undefined>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) form.set(k, v);
  }
  const res = await httpJson('POST', url, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form.toString()
  });
  if (res.status < 200 || res.status >= 300) {
    const detail = res.body?.error_description ?? res.body?.error ?? res.text.slice(0, 240);
    throw new Error(`OAuth token request failed: HTTP ${res.status} ${detail ?? ''}`.trim());
  }
  return res.body;
}
