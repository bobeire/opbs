/**
 * 3-2-1 backup rule assessment: 3 copies of the data (the live original plus
 * two backup copies), on 2 different media, with 1 copy offsite.
 */

export type DestinationKind = 'local' | 'network' | 'cloud';

export interface DestinationAssessment {
  path: string;
  kind: DestinationKind;
  /** Stable media key used to decide whether two locations are distinct media. */
  mediaKey: string;
  offsite: boolean;
  cloudScheme?: string;
}

export interface ThreeTwoOneInput {
  /** Drive roots / locations holding the live source data (e.g. ['C:']). */
  sourceRoots: string[];
  onSite?: string;
  offSite?: string;
  /** User confirms a local/removable destination is physically rotated offsite. */
  removableOffSite?: boolean;
}

export type ThreeTwoOneWarning =
  | 'missingOnSite'
  | 'missingOffSite'
  | 'duplicateDestination'
  | 'sameMediaAsSource'
  | 'onSiteOffsite'
  | 'offSiteNotOffsite'
  | 'sameMedia';

export interface ThreeTwoOneReport {
  copies: number;
  copiesOk: boolean;
  mediaCount: number;
  mediaOk: boolean;
  offsiteOk: boolean;
  ok: boolean;
  onSite?: DestinationAssessment;
  offSite?: DestinationAssessment;
  warnings: ThreeTwoOneWarning[];
}

const CLOUD_SCHEMES = ['s3', 'sftp', 'ftp', 'ftps', 'webdav', 'webdavs', 'onedrive', 'gdrive'] as const;

export function assessDestination(raw: string | undefined | null): DestinationAssessment | undefined {
  const path = (raw ?? '').trim();
  if (!path) return undefined;
  const cloudMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(path);
  if (cloudMatch) {
    const scheme = cloudMatch[1].toLowerCase();
    if ((CLOUD_SCHEMES as readonly string[]).includes(scheme)) {
      return {
        path,
        kind: 'cloud',
        mediaKey: `cloud:${scheme}`,
        offsite: true,
        cloudScheme: scheme
      };
    }
    if (scheme === 'smb' || scheme === 'smb3') {
      const host = path.slice(cloudMatch[0].length).split('/')[0].toLowerCase();
      return { path, kind: 'network', mediaKey: `network:${host || 'smb'}`, offsite: true };
    }
    if (scheme === 'file') {
      const local = path.replace(/^file:\/\/(?:\/)?/i, '').replace(/\//g, '\\');
      return localAssessment(local);
    }
  }
  if (path.startsWith('\\\\')) {
    const host = path.slice(2).split('\\')[0].toLowerCase();
    return { path, kind: 'network', mediaKey: `network:${host || 'unc'}`, offsite: true };
  }
  return localAssessment(path);
}

function localAssessment(path: string): DestinationAssessment {
  const normalized = path.replace(/\//g, '\\');
  const drive = /^([A-Za-z]):/.exec(normalized);
  const root = drive ? `${drive[1].toUpperCase()}:` : normalized.slice(0, 3).toUpperCase();
  return { path, kind: 'local', mediaKey: `drive:${root}`, offsite: false };
}

export function sourceMediaKeys(sourceRoots: string[]): string[] {
  return [...new Set(sourceRoots.map((r) => assessDestination(r)?.mediaKey ?? `drive:${r.toUpperCase()}`))];
}

export function evaluateThreeTwoOne(input: ThreeTwoOneInput): ThreeTwoOneReport {
  const onSite = assessDestination(input.onSite);
  const offSite = assessDestination(input.offSite);
  const warnings: ThreeTwoOneWarning[] = [];
  const sources = sourceMediaKeys(input.sourceRoots);

  if (!onSite) warnings.push('missingOnSite');
  if (!offSite) warnings.push('missingOffSite');
  if (onSite && offSite && onSite.path.toLowerCase() === offSite.path.toLowerCase()) {
    warnings.push('duplicateDestination');
  }
  if (onSite && sources.includes(onSite.mediaKey)) warnings.push('sameMediaAsSource');
  if (offSite && sources.includes(offSite.mediaKey)) warnings.push('sameMediaAsSource');
  if (onSite?.offsite) warnings.push('onSiteOffsite');
  const offSiteIsOffsite = !!offSite && (offSite.offsite || (input.removableOffSite === true && offSite.kind === 'local'));
  if (offSite && !offSiteIsOffsite) warnings.push('offSiteNotOffsite');
  if (onSite && offSite && onSite.mediaKey === offSite.mediaKey) warnings.push('sameMedia');

  const uniqueCopies = new Set<string>();
  if (onSite) uniqueCopies.add(onSite.path.toLowerCase());
  if (offSite) uniqueCopies.add(offSite.path.toLowerCase());
  if (onSite && offSite && onSite.path.toLowerCase() === offSite.path.toLowerCase()) uniqueCopies.delete(offSite.path.toLowerCase());
  const copies = Math.min(3, 1 + uniqueCopies.size);

  const media = new Set<string>(sources);
  if (onSite) media.add(onSite.mediaKey);
  if (offSite) media.add(offSite.mediaKey);

  const copiesOk = copies >= 3;
  const mediaOk = media.size >= 2;
  const offsiteOk = offSiteIsOffsite;

  return {
    copies,
    copiesOk,
    mediaCount: media.size,
    mediaOk,
    offsiteOk,
    ok: copiesOk && mediaOk && offsiteOk && !warnings.includes('duplicateDestination'),
    onSite,
    offSite,
    warnings: [...new Set(warnings)]
  };
}
