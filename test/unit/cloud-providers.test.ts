import { describe, expect, it } from 'vitest';
import {
  S3_PROVIDERS,
  applyS3ProviderPreset,
  normalizeS3Provider
} from '../../src/renderer/lib/cloud-providers';

describe('S3-compatible provider presets', () => {
  const base = {
    provider: 'aws',
    region: 'us-east-1',
    endpoint: '',
    bucket: 'my-backups',
    prefix: 'opbs/',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    forcePathStyle: false,
    objectLockMode: '' as const,
    objectLockRetainDays: 30
  };

  it('fills recommended defaults while preserving credentials and bucket settings', () => {
    const r2 = applyS3ProviderPreset(base, 'r2');
    expect(r2).toMatchObject({
      region: 'auto',
      endpoint: 'https://<account-id>.r2.cloudflarestorage.com',
      forcePathStyle: true,
      bucket: 'my-backups',
      prefix: 'opbs/',
      accessKeyId: 'key',
      secretAccessKey: 'secret'
    });

    const aws = applyS3ProviderPreset(r2, 'aws');
    expect(aws).toMatchObject({ region: 'us-east-1', endpoint: '', forcePathStyle: false });
  });

  it('offers B2, R2, Wasabi, DigitalOcean Spaces and a custom S3-compatible preset', () => {
    expect(S3_PROVIDERS.map((p) => p.id)).toEqual([
      'aws',
      'backblaze',
      'r2',
      'wasabi',
      'digitalocean',
      'custom'
    ]);
    expect(S3_PROVIDERS.find((p) => p.id === 'backblaze')).toMatchObject({
      endpoint: 'https://s3.us-west-004.backblazeb2.com',
      forcePathStyle: true
    });
    expect(S3_PROVIDERS.find((p) => p.id === 'digitalocean')).toMatchObject({
      endpoint: 'https://nyc3.digitaloceanspaces.com',
      forcePathStyle: true
    });
  });

  it('normalizes unknown or legacy provider values to AWS', () => {
    expect(normalizeS3Provider(undefined)).toBe('aws');
    expect(normalizeS3Provider('nope')).toBe('aws');
    expect(normalizeS3Provider('wasabi')).toBe('wasabi');
  });
});
