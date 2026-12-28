import { describe, expect, it } from 'vitest';
import { collectDoctorReport, formatDoctorReport } from '../../src/main/utils/doctor';

describe('doctor diagnostics', () => {
  it('collects platform, environment and cloud profile checks', async () => {
    const report = await collectDoctorReport({
      cloud: {
        onedrive: { clientId: 'id', refreshToken: 'rt' },
        gdrive: { clientId: '', refreshToken: '' }
      }
    });
    expect(report.platform).toBe(process.platform);
    expect(report.node).toBe(process.version);
    const ids = report.checks.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['platform', 'elevation', 'vss', 'adk', 'winfsp', 'cloudProfiles', 'tempSpace', 'logDir']));
    const cloud = report.checks.find((c) => c.id === 'cloudProfiles');
    expect(cloud?.status).toBe('ok');
    expect(cloud?.detail).toMatch(/1 OAuth profile/);
    const lines = formatDoctorReport(report);
    expect(lines[0]).toContain('OPBS doctor');
    expect(lines.some((line) => line.startsWith('[ok]') || line.startsWith('[warn]') || line.startsWith('[fail]'))).toBe(true);
  });

  it('warns when no OAuth cloud profiles are configured', async () => {
    const report = await collectDoctorReport({ cloud: {} });
    expect(report.checks.find((c) => c.id === 'cloudProfiles')?.status).toBe('warn');
  });
});
