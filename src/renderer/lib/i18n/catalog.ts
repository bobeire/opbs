/**
 * English source catalog and the fallback for every other language.
 *
 * Keys are stable identifiers, not English sentences, so a translation can be
 * reworded without changing code. Interpolation uses `{name}` placeholders.
 *
 * Only user-facing UI text belongs here. Keep product names (OPBS), CLI flags,
 * file extensions, disk/partition terminology and error codes untranslated.
 */
export const en = {
  'app.tagline': 'Open Pickle Backup System',

  'nav.home': 'Home',
  'nav.dashboard': 'Dashboard',
  'nav.newBackup': 'New Backup',
  'nav.filesAndFolders': 'Files & Folders',
  'nav.fileBackups': 'File Backups',
  'nav.restore': 'Restore',
  'nav.migrate': 'Migrate',
  'nav.partitionCopy': 'Partition Copy',
  'nav.diskTools': 'Disk Tools',
  'nav.repositories': 'Repositories',
  'nav.schedules': 'Schedules',
  'nav.configBuilder': 'Config Builder',
  'nav.browseFiles': 'Browse Files',
  'nav.recoveryMedia': 'Recovery Media',
  'nav.volumeShadowCopy': 'Volume Shadow Copy',
  'nav.network': 'Network',
  'nav.logs': 'Logs',
  'nav.settings': 'Settings',
  'nav.running': 'Running',

  'settings.title': 'Settings',
  'settings.appearance': 'Appearance',
  'settings.theme.system': 'Match Windows',
  'settings.theme.light': 'Light',
  'settings.theme.dark': 'Dark',
  'settings.interfaceView': 'Interface view',
  'settings.interfaceView.help':
    'Advanced is the current full view. Standard shows a shorter home page and sidebar. Choose a view, then use Save Settings to apply it.',
  'settings.interfaceView.advanced': 'Advanced',
  'settings.interfaceView.standard': 'Standard',
  'settings.language': 'Language',
  'settings.language.system': 'System default',
  'settings.language.english': 'English',
  'settings.language.help':
    'Additional languages appear here when translations are available. Anything not translated falls back to English.'
} as const;

/** Every message key the app can ask for. */
export type MessageKey = keyof typeof en;

/** A complete catalog. English is the only complete one today. */
export type MessageCatalog = Record<MessageKey, string>;

/** A translation file may cover any subset of keys. */
export type PartialMessageCatalog = Partial<MessageCatalog>;
