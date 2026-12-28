import { describe, expect, it } from 'vitest';
import {
  destinationProviderForValue,
  destinationProvidersFromSettings
} from '../../src/renderer/lib/destination-picker';

const settings = {
  cloud: {
    s3: { bucket: 'backups', prefix: 'opbs/', accessKeyId: 'key', secretAccessKey: 'secret' },
    sftp: { host: 'sftp.example', username: 'alice', remotePath: 'backups', password: 'pw' },
    ftp: { host: 'ftp.example', port: 990, username: 'alice', remotePath: 'opbs', password: 'pw', secure: 'implicit' },
    webdav: { host: 'dav.example', port: 8443, username: 'alice', remotePath: 'dav/OPBS', password: 'pw', secure: true },
    onedrive: { clientId: 'od-id', remotePath: 'OPBS', refreshToken: 'od-rt', account: 'me@example.com' },
    gdrive: { clientId: 'gd-id', clientSecret: 'gd-secret', remotePath: 'OPBS', refreshToken: 'gd-rt', account: 'g@example.com' }
  }
};

describe('cloud destination picker profiles', () => {
  it('builds destination URIs from configured cloud profiles', () => {
    const providers = destinationProvidersFromSettings(settings);
    const byId = Object.fromEntries(providers.map((p) => [p.id, p]));
    expect(byId.s3).toMatchObject({ configured: true, uri: 's3://backups/opbs' });
    expect(byId.sftp).toMatchObject({ configured: true, uri: 'sftp://alice@sftp.example/backups' });
    expect(byId.ftp).toMatchObject({ configured: true });
    expect(byId.ftp.uri).toMatch(/^ftps:\/\/alice@ftp\.example:990\/opbs$/);
    expect(byId.webdav).toMatchObject({ configured: true, uri: 'webdavs://alice@dav.example:8443/dav/OPBS' });
    expect(byId.onedrive).toMatchObject({ configured: true, uri: 'onedrive://OPBS', detail: 'me@example.com' });
    expect(byId.gdrive).toMatchObject({ configured: true, uri: 'gdrive://OPBS', detail: 'g@example.com' });
  });

  it('marks incomplete profiles unconfigured and still infers destination providers', () => {
    const providers = destinationProvidersFromSettings({ cloud: { s3: { bucket: 'b' } } });
    expect(providers.find((p) => p.id === 's3')?.configured).toBe(false);
    expect(providers.find((p) => p.id === 'onedrive')?.configured).toBe(false);
    expect(providers.find((p) => p.id === 'local')).toMatchObject({ configured: true });
    expect(destinationProviderForValue('webdavs://host/path')).toBe('webdav');
    expect(destinationProviderForValue('onedrive://OPBS')).toBe('onedrive');
    expect(destinationProviderForValue('gdrive://OPBS')).toBe('gdrive');
    expect(destinationProviderForValue('D:\\Backups')).toBe('local');
  });
});
