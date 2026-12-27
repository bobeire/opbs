import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as http from 'http';
import * as crypto from 'crypto';
import { createPkce, runOAuthLoopback } from '../../src/main/utils/oauth';
import { parseOneDriveLocation, resolveOneDriveConfig, signInOneDrive } from '../../src/main/utils/onedrive';
import { parseGDriveLocation, resolveGDriveConfig, signInGDrive } from '../../src/main/utils/gdrive';
import { isNonFilesystemLocation } from '../../src/main/utils/location';
import { cloudStoreFromLocation } from '../../src/main/utils/cloud-store';

function followCallback(authUrl: string, code: string): void {
  const url = new URL(authUrl);
  const redirect = url.searchParams.get('redirect_uri')!;
  const state = url.searchParams.get('state')!;
  http.get(`${redirect}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, (res) => {
    res.resume();
  });
}

interface MockServer {
  port: number;
  requests: Array<{ method: string; url: string; body: string }>;
  close: () => Promise<void>;
}

function startMock(handler: (method: string, url: string, body: string, res: http.ServerResponse) => void): Promise<MockServer> {
  const requests: Array<{ method: string; url: string; body: string }> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.from(c)));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      requests.push({ method: req.method ?? '', url: req.url ?? '', body });
      handler(req.method ?? '', req.url ?? '', body, res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({
        port,
        requests,
        close: () => new Promise<void>((done) => server.close(() => done()))
      });
    });
  });
}

describe('OAuth loopback + PKCE', () => {
  it('builds an S256 PKCE pair', () => {
    const pair = createPkce();
    expect(pair.verifier.length).toBeGreaterThan(40);
    expect(pair.challenge).toBe(crypto.createHash('sha256').update(pair.verifier).digest('base64url'));
  });

  it('resolves the authorization code and verifies state', async () => {
    let seenChallenge = '';
    const result = await runOAuthLoopback({
      buildAuthUrl: (redirectUri, state, pkce) => {
        seenChallenge = pkce.challenge;
        return `http://auth.test/?redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}`;
      },
      openUrl: (url) => followCallback(url, 'auth-code-1')
    });
    expect(result.code).toBe('auth-code-1');
    expect(crypto.createHash('sha256').update(result.codeVerifier).digest('base64url')).toBe(seenChallenge);
  });

  it('rejects an OAuth error callback', async () => {
    await expect(
      runOAuthLoopback({
        buildAuthUrl: (redirectUri, state) => `http://auth.test/?redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}`,
        openUrl: (url) => {
          const u = new URL(url);
          http.get(`${u.searchParams.get('redirect_uri')}?error=access_denied&state=${u.searchParams.get('state')}`, (res) => res.resume());
        }
      })
    ).rejects.toThrow(/access_denied/);
  });
});

describe('OneDrive / Google Drive config and sign-in', () => {
  let server: MockServer;

  beforeAll(async () => {
    server = await startMock((method, url, body, res) => {
      if (url.startsWith('/common/oauth2/v2.0/token') && method === 'POST') {
        const params = new URLSearchParams(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          access_token: params.get('grant_type') === 'refresh_token' ? 'od-access-refreshed' : 'od-access',
          refresh_token: 'od-refresh-token',
          expires_in: 3600
        }));
        return;
      }
      if (url.startsWith('/v1.0/me')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ displayName: 'Test User', userPrincipalName: 'test@example.com' }));
        return;
      }
      if (url.startsWith('/token') && method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'gd-access', refresh_token: 'gd-refresh-token', expires_in: 3600 }));
        return;
      }
      if (url.startsWith('/userinfo')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ email: 'gtest@example.com' }));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
  });

  afterAll(async () => {
    await server.close();
  });

  it('parses and resolves URI/profile/env fallbacks', () => {
    expect(parseOneDriveLocation('onedrive://Backups/Weekly')).toEqual({ remotePath: 'Backups/Weekly' });
    expect(resolveOneDriveConfig({ clientId: 'p-id', tenant: 'consumers', remotePath: 'OPBS', refreshToken: 'r' }, 'onedrive://', {})).toMatchObject({
      clientId: 'p-id',
      tenant: 'consumers',
      remotePath: 'OPBS',
      refreshToken: 'r'
    });
    expect(
      resolveOneDriveConfig(undefined, 'onedrive://Sub', {
        OPBS_ONEDRIVE_CLIENT_ID: 'env-id',
        OPBS_ONEDRIVE_REFRESH_TOKEN: 'env-rt'
      })
    ).toMatchObject({ clientId: 'env-id', tenant: 'common', remotePath: 'Sub', refreshToken: 'env-rt' });

    expect(parseGDriveLocation('gdrive://Backups/Weekly')).toEqual({ remotePath: 'Backups/Weekly' });
    expect(
      resolveGDriveConfig(undefined, 'gdrive://', {
        OPBS_GDRIVE_CLIENT_ID: 'g-id',
        OPBS_GDRIVE_CLIENT_SECRET: 'g-secret',
        OPBS_GDRIVE_REFRESH_TOKEN: 'g-rt'
      })
    ).toMatchObject({ clientId: 'g-id', clientSecret: 'g-secret', remotePath: '', refreshToken: 'g-rt' });
    expect(isNonFilesystemLocation('onedrive://x')).toBe(true);
    expect(isNonFilesystemLocation('gdrive://x')).toBe(true);
    expect(() => cloudStoreFromLocation('onedrive://x', {})).toThrow(/needs a client ID/);
    expect(() => cloudStoreFromLocation('gdrive://x', {})).toThrow(/needs a client ID/);
  });

  it('completes OneDrive PKCE sign-in against the token/user-info endpoint', async () => {
    const result = await signInOneDrive({
      clientId: 'client-id',
      tenant: 'common',
      loginBase: `http://127.0.0.1:${server.port}`,
      apiBase: `http://127.0.0.1:${server.port}/v1.0`,
      openUrl: (url) => {
        expect(url).toContain('code_challenge_method=S256');
        expect(url).toContain('Files.ReadWrite.AppFolder');
        followCallback(url, 'onedrive-code');
      }
    });
    expect(result).toMatchObject({ refreshToken: 'od-refresh-token', accessToken: 'od-access', account: 'test@example.com' });
    const tokenReq = server.requests.find((r) => r.url.startsWith('/common/oauth2/v2.0/token'))!;
    expect(new URLSearchParams(tokenReq.body).get('code')).toBe('onedrive-code');
    expect(new URLSearchParams(tokenReq.body).get('code_verifier')).toBeTruthy();
  });

  it('completes Google Drive PKCE sign-in and returns the account', async () => {
    const result = await signInGDrive({
      clientId: 'g-id',
      clientSecret: 'g-secret',
      authBase: `http://127.0.0.1:${server.port}`,
      tokenBase: `http://127.0.0.1:${server.port}`,
      userInfoUrl: `http://127.0.0.1:${server.port}/userinfo`,
      openUrl: (url) => {
        expect(url).toContain('access_type=offline');
        expect(url).toContain('drive.file');
        followCallback(url, 'gdrive-code');
      }
    });
    expect(result).toMatchObject({ refreshToken: 'gd-refresh-token', accessToken: 'gd-access', account: 'gtest@example.com' });
    const tokenReq = server.requests.find((r) => r.url.startsWith('/token') && r.body.includes('gdrive-code'))!;
    expect(new URLSearchParams(tokenReq.body).get('client_secret')).toBe('g-secret');
  });
});
