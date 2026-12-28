export type DestinationProviderId = 'local' | 's3' | 'sftp' | 'ftp' | 'webdav' | 'onedrive' | 'gdrive';

export interface DestinationProvider {
  id: DestinationProviderId;
  labelKey: string;
  uri?: string;
  detail?: string;
  configured: boolean;
  settingsHint: string;
}

export interface CloudSettingsLike {
  cloud?: {
    s3?: { bucket?: string; prefix?: string; accessKeyId?: string; secretAccessKey?: string };
    sftp?: { host?: string; username?: string; remotePath?: string; password?: string; privateKey?: string };
    ftp?: { host?: string; port?: number; username?: string; password?: string; remotePath?: string; secure?: string };
    webdav?: { host?: string; port?: number; username?: string; password?: string; remotePath?: string; secure?: boolean };
    onedrive?: { clientId?: string; remotePath?: string; refreshToken?: string; account?: string };
    gdrive?: { clientId?: string; clientSecret?: string; remotePath?: string; refreshToken?: string; account?: string };
  };
}

function cleanPath(value: string | undefined): string {
  return (value ?? '').trim().replace(/^\/+|\/+$/g, '');
}

function encodeUser(value: string | undefined): string {
  return encodeURIComponent((value ?? '').trim());
}

/** Build cloud destination options from saved Settings → Cloud profiles. */
export function destinationProvidersFromSettings(settings: CloudSettingsLike | null | undefined): DestinationProvider[] {
  const cloud = settings?.cloud ?? {};
  const s3 = cloud.s3;
  const sftp = cloud.sftp;
  const ftp = cloud.ftp;
  const webdav = cloud.webdav;
  const onedrive = cloud.onedrive;
  const gdrive = cloud.gdrive;

  const s3Prefix = cleanPath(s3?.prefix);
  const s3Configured = !!(s3?.bucket && s3.accessKeyId && s3.secretAccessKey);
  const sftpConfigured = !!(sftp?.host && sftp.username && (sftp.password || sftp.privateKey));
  const ftpConfigured = !!(ftp?.host && ftp.username && ftp.password);
  const webdavConfigured = !!(webdav?.host && webdav.username && webdav.password);
  const oneDriveConfigured = !!(onedrive?.clientId && onedrive.refreshToken);
  const gDriveConfigured = !!(gdrive?.clientId && gdrive.clientSecret && gdrive.refreshToken);

  const webdavScheme = webdav?.secure === false ? 'webdav' : 'webdavs';
  const webdavPort = webdav?.port && webdav.port !== (webdavScheme === 'webdavs' ? 443 : 80) ? `:${webdav.port}` : '';
  const ftpScheme = ftp?.secure && ftp.secure !== 'plain' ? 'ftps' : 'ftp';
  const ftpPort = ftp?.port && ftp.port !== 21 ? `:${ftp.port}` : '';

  return [
    {
      id: 'local',
      labelKey: 'destinationPicker.local',
      configured: true,
      settingsHint: ''
    },
    {
      id: 's3',
      labelKey: 'destinationPicker.s3',
      uri: s3?.bucket ? `s3://${s3.bucket}${s3Prefix ? '/' + s3Prefix : ''}` : undefined,
      detail: s3?.bucket,
      configured: s3Configured,
      settingsHint: 'Settings → Cloud (S3)'
    },
    {
      id: 'sftp',
      labelKey: 'destinationPicker.sftp',
      uri: sftp?.host
        ? `sftp://${encodeUser(sftp.username)}@${sftp.host}${cleanPath(sftp.remotePath) ? '/' + cleanPath(sftp.remotePath) : ''}`
        : undefined,
      detail: sftp?.host,
      configured: sftpConfigured,
      settingsHint: 'Settings → Cloud (SFTP)'
    },
    {
      id: 'ftp',
      labelKey: 'destinationPicker.ftp',
      uri: ftp?.host
        ? `${ftpScheme}://${encodeUser(ftp.username)}@${ftp.host}${ftpPort}${cleanPath(ftp.remotePath) ? '/' + cleanPath(ftp.remotePath) : ''}`
        : undefined,
      detail: ftp?.host,
      configured: ftpConfigured,
      settingsHint: 'Settings → Cloud (FTP/FTPS)'
    },
    {
      id: 'webdav',
      labelKey: 'destinationPicker.webdav',
      uri: webdav?.host
        ? `${webdavScheme}://${encodeUser(webdav.username)}@${webdav.host}${webdavPort}${cleanPath(webdav.remotePath) ? '/' + cleanPath(webdav.remotePath) : ''}`
        : undefined,
      detail: webdav?.host,
      configured: webdavConfigured,
      settingsHint: 'Settings → Cloud (WebDAV)'
    },
    {
      id: 'onedrive',
      labelKey: 'destinationPicker.onedrive',
      uri: oneDriveConfigured ? `onedrive://${cleanPath(onedrive?.remotePath) || 'OPBS'}` : undefined,
      detail: onedrive?.account,
      configured: oneDriveConfigured,
      settingsHint: 'Settings → Cloud (OneDrive)'
    },
    {
      id: 'gdrive',
      labelKey: 'destinationPicker.gdrive',
      uri: gDriveConfigured ? `gdrive://${cleanPath(gdrive?.remotePath) || 'OPBS'}` : undefined,
      detail: gdrive?.account,
      configured: gDriveConfigured,
      settingsHint: 'Settings → Cloud (Google Drive)'
    }
  ];
}

export function destinationProviderForValue(value: string): DestinationProviderId {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith('s3://')) return 's3';
  if (trimmed.startsWith('sftp://')) return 'sftp';
  if (trimmed.startsWith('ftp://') || trimmed.startsWith('ftps://')) return 'ftp';
  if (trimmed.startsWith('webdav://') || trimmed.startsWith('webdavs://')) return 'webdav';
  if (trimmed.startsWith('onedrive://')) return 'onedrive';
  if (trimmed.startsWith('gdrive://')) return 'gdrive';
  return 'local';
}
