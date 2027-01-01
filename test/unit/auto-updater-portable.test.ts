import { describe, it, expect, beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const send = vi.fn();
  const clearPortableUpdaterCache = vi.fn(() => true);
  const downloadUpdate = vi.fn(async () => undefined);
  const checkForUpdates = vi.fn(async () => ({}));
  const quitAndInstall = vi.fn();
  const openExternal = vi.fn(async () => undefined);
  return {
    handlers,
    send,
    clearPortableUpdaterCache,
    downloadUpdate,
    checkForUpdates,
    quitAndInstall,
    openExternal,
    portable: { value: true },
    autoUpdater: {
      autoDownload: true,
      autoInstallOnAppQuit: true,
      setFeedURL: vi.fn(),
      on: (event: string, cb: (...args: unknown[]) => void) => {
        handlers.set(event, cb);
      },
      downloadUpdate,
      checkForUpdates,
      quitAndInstall
    }
  };
});

vi.mock('electron', () => ({
  app: {
    getName: () => 'opbs',
    isPackaged: true
  },
  shell: { openExternal: hoisted.openExternal }
}));

vi.mock('electron-updater', () => ({ autoUpdater: hoisted.autoUpdater }));

vi.mock('../../src/main/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}));

vi.mock('../../src/main/utils/portable-runtime', () => ({
  isPortableBuild: () => hoisted.portable.value
}));

vi.mock('../../src/main/utils/portable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/utils/portable')>();
  return { ...actual, clearPortableUpdaterCache: hoisted.clearPortableUpdaterCache };
});

import {
  initAutoUpdater,
  openUpdateReleasePage,
  quitAndInstall
} from '../../src/main/utils/auto-updater';

const fakeWindow = { webContents: { send: hoisted.send } } as never;

describe('portable update flow (issue #35)', () => {
  beforeEach(() => {
    hoisted.handlers.clear();
    hoisted.send.mockClear();
    hoisted.clearPortableUpdaterCache.mockClear();
    hoisted.downloadUpdate.mockClear();
    hoisted.quitAndInstall.mockClear();
    hoisted.openExternal.mockClear();
    hoisted.autoUpdater.autoDownload = true;
    hoisted.autoUpdater.autoInstallOnAppQuit = true;
    hoisted.portable.value = true;
  });

  it('never downloads or installs an update for a portable build', async () => {
    initAutoUpdater(fakeWindow, false);

    expect(hoisted.clearPortableUpdaterCache).toHaveBeenCalledTimes(1);
    expect(hoisted.autoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(hoisted.autoUpdater.autoDownload).toBe(false);

    hoisted.handlers.get('update-available')!({ version: '1.25.0' });
    expect(hoisted.downloadUpdate).not.toHaveBeenCalled();
    expect(hoisted.send).toHaveBeenCalledWith('update-status', {
      status: 'portable-available',
      version: '1.25.0',
      url: 'https://github.com/bobeire/opbs/releases/tag/v1.25.0'
    });

    // A stale downloaded event is ignored, and install requests are refused.
    hoisted.send.mockClear();
    hoisted.handlers.get('update-downloaded')!({ version: '1.25.0' });
    expect(hoisted.send).not.toHaveBeenCalled();
    expect(quitAndInstall()).toBe(false);
    expect(hoisted.quitAndInstall).not.toHaveBeenCalled();

    expect(await openUpdateReleasePage('1.25.0')).toBe(true);
    expect(hoisted.openExternal).toHaveBeenCalledWith(
      'https://github.com/bobeire/opbs/releases/tag/v1.25.0'
    );
  });

  it('keeps automatic download and install for installed builds', () => {
    hoisted.portable.value = false;
    initAutoUpdater(fakeWindow, false);

    expect(hoisted.clearPortableUpdaterCache).not.toHaveBeenCalled();
    expect(hoisted.autoUpdater.autoInstallOnAppQuit).toBe(true);

    hoisted.handlers.get('update-available')!({ version: '1.25.0' });
    expect(hoisted.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(hoisted.send).toHaveBeenCalledWith('update-status', {
      status: 'available',
      version: '1.25.0'
    });

    hoisted.handlers.get('update-downloaded')!({ version: '1.25.0' });
    expect(hoisted.send).toHaveBeenCalledWith('update-status', {
      status: 'downloaded',
      version: '1.25.0'
    });

    expect(quitAndInstall()).toBe(true);
    expect(hoisted.quitAndInstall).toHaveBeenCalledTimes(1);
  });
});
