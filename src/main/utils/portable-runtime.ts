import { app } from 'electron';
import * as fs from 'fs';
import { detectPortableBuild } from './portable';

/** Runtime wrapper around the pure portable probe. */
export function isPortableBuild(): boolean {
  return detectPortableBuild({
    platform: process.platform,
    env: process.env,
    packaged: app.isPackaged === true,
    exePath: process.execPath,
    exists: (candidate) => fs.existsSync(candidate)
  });
}
