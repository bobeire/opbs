import { describe, expect, it } from 'vitest';
import { assessDestination, evaluateThreeTwoOne } from '../../src/renderer/lib/three-two-one';

describe('3-2-1 evaluator', () => {
  it('classifies local, network and cloud destinations', () => {
    expect(assessDestination('D:\\Backups')).toMatchObject({ kind: 'local', mediaKey: 'drive:D:', offsite: false });
    expect(assessDestination('\\\\nas\\share\\opbs')).toMatchObject({ kind: 'network', mediaKey: 'network:nas', offsite: true });
    expect(assessDestination('smb://nas/opbs')).toMatchObject({ kind: 'network', offsite: true });
    expect(assessDestination('s3://bucket/prefix')).toMatchObject({ kind: 'cloud', mediaKey: 'cloud:s3', offsite: true });
    expect(assessDestination('onedrive://OPBS')).toMatchObject({ kind: 'cloud', mediaKey: 'cloud:onedrive', offsite: true });
    expect(assessDestination('gdrive://OPBS')).toMatchObject({ kind: 'cloud', mediaKey: 'cloud:gdrive', offsite: true });
  });

  it('passes when source + local backup + offsite cloud cover three copies, two media and one offsite', () => {
    const report = evaluateThreeTwoOne({
      sourceRoots: ['C:'],
      onSite: 'D:\\Backups',
      offSite: 's3://bucket/prefix'
    });
    expect(report).toMatchObject({ copies: 3, copiesOk: true, mediaOk: true, offsiteOk: true, ok: true });
    expect(report.warnings).toEqual([]);
  });

  it('warns on same-disk, duplicate, local-offsite and missing destinations', () => {
    expect(evaluateThreeTwoOne({ sourceRoots: ['C:'], onSite: 'C:\\Backups', offSite: 'gdrive://x' }).warnings).toContain('sameMediaAsSource');
    expect(evaluateThreeTwoOne({ sourceRoots: ['C:'], onSite: 'D:\\a', offSite: 'D:\\a' }).warnings).toEqual(
      expect.arrayContaining(['duplicateDestination', 'sameMedia'])
    );
    expect(evaluateThreeTwoOne({ sourceRoots: ['C:'], onSite: 'D:\\a', offSite: 'E:\\offsite' }).warnings).toContain('offSiteNotOffsite');
    const overridden = evaluateThreeTwoOne({ sourceRoots: ['C:'], onSite: 'D:\\a', offSite: 'E:\\offsite', removableOffSite: true });
    expect(overridden.ok).toBe(true);
    expect(evaluateThreeTwoOne({ sourceRoots: ['C:'] }).warnings).toEqual(expect.arrayContaining(['missingOnSite', 'missingOffSite']));
  });
});
