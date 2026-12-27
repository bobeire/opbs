/**
 * Renderer-side check for the cloud URI schemes supported by the main process
 * (S3, SFTP, FTP/FTPS, WebDAV). Keep in sync with main/utils/location.ts.
 */
export function isCloudDestination(value: string | undefined | null): boolean {
  return /^(?:s3|sftp|ftps?|webdavs?|onedrive|gdrive):\/\//i.test((value ?? '').trim());
}
