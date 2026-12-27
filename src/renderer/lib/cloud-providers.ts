/**
 * S3-compatible provider presets for the Settings → Cloud (S3) form.
 *
 * The S3 client itself is provider-agnostic (SigV4 + custom endpoint), so a
 * preset only fills the endpoint/region/path-style defaults a provider
 * expects. Users still replace placeholders such as `<account-id>` with their
 * own account value and can edit every field afterwards.
 */

export type S3ProviderId = 'aws' | 'backblaze' | 'r2' | 'wasabi' | 'digitalocean' | 'custom';

export interface S3ProviderPreset {
  id: S3ProviderId;
  region: string;
  endpoint: string;
  forcePathStyle: boolean;
}

export const S3_PROVIDERS: S3ProviderPreset[] = [
  { id: 'aws', region: 'us-east-1', endpoint: '', forcePathStyle: false },
  {
    id: 'backblaze',
    region: 'us-west-004',
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    forcePathStyle: true
  },
  {
    id: 'r2',
    region: 'auto',
    endpoint: 'https://<account-id>.r2.cloudflarestorage.com',
    forcePathStyle: true
  },
  {
    id: 'wasabi',
    region: 'us-east-1',
    endpoint: 'https://s3.us-east-1.wasabisys.com',
    forcePathStyle: true
  },
  {
    id: 'digitalocean',
    region: 'nyc3',
    endpoint: 'https://nyc3.digitaloceanspaces.com',
    forcePathStyle: true
  },
  { id: 'custom', region: 'us-east-1', endpoint: '', forcePathStyle: true }
];

export function normalizeS3Provider(value: unknown): S3ProviderId {
  return S3_PROVIDERS.some((p) => p.id === value) ? (value as S3ProviderId) : 'aws';
}

/**
 * Fill endpoint/region/path-style from the selected preset. Bucket, prefix,
 * keys and Object Lock settings are left untouched.
 */
export function applyS3ProviderPreset<T extends { region: string; endpoint: string; forcePathStyle: boolean }>(
  current: T,
  id: S3ProviderId
): T {
  const preset = S3_PROVIDERS.find((p) => p.id === normalizeS3Provider(id)) ?? S3_PROVIDERS[0];
  return {
    ...current,
    region: preset.region,
    endpoint: preset.endpoint,
    forcePathStyle: preset.forcePathStyle
  };
}
