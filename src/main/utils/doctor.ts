import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { locateAdk, peArchForProcess } from './adk';
import { queryVssServiceState } from './vss';
import { winfspAvailable } from '../imaging/mount-manager';
import { isElevatedSync } from '../imaging/migrate/identity';
import { logger } from './logger';

export interface DoctorCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
}

export interface DoctorReport {
  generatedAt: string;
  version: string;
  platform: string;
  arch: string;
  node: string;
  checks: DoctorCheck[];
}

function appVersion(): string {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function collectDoctorReport(settings?: unknown): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  const onWindows = process.platform === 'win32';
  checks.push({
    id: 'platform',
    label: 'Platform',
    status: onWindows ? 'ok' : 'warn',
    detail: `${process.platform} ${process.arch} (GUI and WinPE rescue media are Windows-focused)`
  });
  checks.push({
    id: 'elevation',
    label: 'Elevated process',
    status: isElevatedSync() ? 'ok' : 'warn',
    detail: isElevatedSync() ? 'Running elevated' : 'Not elevated; jobs use the helper/UAC prompt'
  });
  if (onWindows) {
    try {
      const vss = await queryVssServiceState();
      checks.push({
        id: 'vss',
        label: 'Volume Shadow Copy service',
        status: vss.running ? 'ok' : 'warn',
        detail: vss.running ? 'Running' : `State: ${vss.state}${vss.queryError ? ' - ' + vss.queryError : ''}`
      });
    } catch (error) {
      checks.push({
        id: 'vss',
        label: 'Volume Shadow Copy service',
        status: 'warn',
        detail: error instanceof Error ? error.message : String(error)
      });
    }
    const adk = locateAdk(peArchForProcess());
    checks.push({
      id: 'adk',
      label: 'Windows ADK (WinPE media build)',
      status: adk ? 'ok' : 'warn',
      detail: adk ? `Found: ${adk.root ?? adk.copype ?? 'ADK tools'}` : 'Not found - needed to build WinPE recovery media'
    });
    const winfsp = winfspAvailable();
    checks.push({
      id: 'winfsp',
      label: 'WinFsp runtime (read-only mounts)',
      status: winfsp ? 'ok' : 'warn',
      detail: winfsp ? 'Available' : 'Not installed'
    });
  } else {
    checks.push({ id: 'vss', label: 'Volume Shadow Copy service', status: 'warn', detail: 'Windows-only check' });
    checks.push({ id: 'adk', label: 'Windows ADK', status: 'warn', detail: 'Windows-only check' });
    checks.push({ id: 'winfsp', label: 'WinFsp runtime', status: 'warn', detail: 'Windows-only check' });
  }
  const cloud = ((settings as { cloud?: Record<string, { clientId?: string; refreshToken?: string }> } | undefined)?.cloud ?? {});
  const configuredCloud = Object.entries(cloud).filter(([, p]) => !!(p && (p.clientId || p.refreshToken))).length;
  checks.push({
    id: 'cloudProfiles',
    label: 'Cloud profiles',
    status: configuredCloud > 0 ? 'ok' : 'warn',
    detail: configuredCloud > 0 ? `${configuredCloud} OAuth profile(s) configured (test connections in Settings)` : 'No OAuth cloud profiles configured'
  });
  checks.push({
    id: 'tempSpace',
    label: 'Temp directory',
    status: fs.existsSync(os.tmpdir()) ? 'ok' : 'fail',
    detail: os.tmpdir()
  });
  try {
    const logDir = logger.getLogDir();
    checks.push({
      id: 'logDir',
      label: 'Log directory',
      status: fs.existsSync(logDir) ? 'ok' : 'warn',
      detail: logDir
    });
  } catch (error) {
    checks.push({
      id: 'logDir',
      label: 'Log directory',
      status: 'warn',
      detail: error instanceof Error ? error.message : String(error)
    });
  }
  return {
    generatedAt: new Date().toISOString(),
    version: appVersion(),
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    checks
  };
}

export function formatDoctorReport(report: DoctorReport): string[] {
  const lines = [`OPBS doctor - ${report.version} (${report.platform} ${report.arch}, Node ${report.node})`];
  for (const check of report.checks) {
    lines.push(`${check.status === 'ok' ? '[ok]  ' : check.status === 'warn' ? '[warn] ' : '[fail] '}${check.label}: ${check.detail}`);
  }
  return lines;
}
