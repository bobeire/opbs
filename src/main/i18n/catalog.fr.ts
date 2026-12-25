/**
 * French translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const fr: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Fichier',
  'main.menu.newBackup': 'Nouvelle sauvegarde',
  'main.menu.restore': 'Restaurer',
  'main.menu.browseFiles': 'Parcourir les fichiers',
  'main.menu.help': 'Aide',
  'main.menu.about': 'À propos d’OPBS',
  'main.menu.website': 'Site web',
  'main.menu.checkForUpdates': 'Rechercher des mises à jour',

  'main.quit.keepOpen': 'Garder OPBS ouvert',
  'main.quit.quitAnyway': 'Quitter quand même',
  'main.quit.title': 'Opération en cours',
  'main.quit.message': 'Une opération est encore en cours.',
  'main.quit.detail':
    'Fermer OPBS maintenant peut l’interrompre. Gardez la fenêtre ouverte jusqu’à la fin, ou quittez quand même.',

  'main.about.windowTitle': 'À propos d’OPBS',
  'main.about.version': 'Version {version}',
  'main.about.description':
    'Outil de création d’images disque et de sauvegarde compatible avec Macrium&nbsp;Reflect, sauvegardes planifiées, stockage cloud et exploration d’images en lecture seule.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Exporter les paramètres d’OPBS',
  'main.dialog.importSettings': 'Importer les paramètres d’OPBS',
  'main.dialog.saveLog': 'Enregistrer le journal d’OPBS',

  'main.notify.warningSuffix': ' avec {count} avertissement(s)',
  'main.notify.moreSuffix': ' (+{count} de plus)',
  'main.notify.unknownError': 'Erreur inconnue',

  'main.notify.backup.titleSuccess': 'Sauvegarde OPBS terminée',
  'main.notify.backup.titleFailure': 'Échec de la sauvegarde OPBS',
  'main.notify.backup.bodySuccess': 'Sauvegarde terminée{warnings} — {bytes} écrits.',

  'main.notify.restore.titleSuccess': 'Restauration OPBS terminée',
  'main.notify.restore.titleFailure': 'Échec de la restauration OPBS',
  'main.notify.restore.bodySuccess':
    'Restauration terminée{warnings} — {targets} cible(s), {bytes} écrits.',

  'main.dialog.saveVmDisk': 'Enregistrer le disque de VM',
  'main.dialog.vmDiskFilter': 'Disque virtuel (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Disque de VM OPBS prêt',
  'main.notify.vmDisk.titleFailure': 'Échec de la conversion du disque de VM OPBS',
  'main.notify.vmDisk.bodySuccess': 'Disque de VM prêt{warnings} - {bytes} écrits dans {path}.',

  'main.notify.clone.titleSuccess': 'Clonage OPBS terminé',
  'main.notify.clone.titleFailure': 'Échec du clonage OPBS',
  'main.notify.clone.bodySuccess': 'Clonage terminé{warnings} — {targets} cible(s), {bytes} copiés.',

  'main.notify.fileBackup.titleSuccess': 'Sauvegarde de fichiers OPBS terminée',
  'main.notify.fileBackup.titleSuccessDryRun': 'Simulation de sauvegarde de fichiers OPBS terminée',
  'main.notify.fileBackup.titleFailure': 'Échec de la sauvegarde de fichiers OPBS',
  'main.notify.fileBackup.bodySuccess':
    'Sauvegarde de fichiers{dryRun} terminée{warnings} — {bytes} lus, {files} fichier(s).',
  'main.notify.fileBackup.dryRunSuffix': ' (simulation)',
  'main.notify.fileBackup.failureFallback': 'La sauvegarde de fichiers ne s’est pas terminée',

  'main.notify.fileRestore.titleSuccess': 'Restauration de fichiers OPBS terminée',
  'main.notify.fileRestore.titleFailure': 'Échec de la restauration de fichiers OPBS',
  'main.notify.fileRestore.bodySuccess':
    'Restauration de fichiers terminée{warnings} — {count} fichier(s) restaurés vers {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS terminé',
  'main.notify.scheduled.titleFailure': 'Échec d’OPBS',
  'main.notify.scheduled.bodySuccess': '{name} a fini d’écrire {mb} Mo dans {dir}',
  'main.notify.scheduled.bodyFailure': 'Échec de {name} : {error}',
  'main.notify.scheduled.retryingTitle': 'Nouvelle tentative de sauvegarde planifiée OPBS',
  'main.notify.scheduled.retryingBody':
    'Échec de {name}, nouvelle tentative ({attempt}/{max}) dans {minutes} min : {message}',

  'main.notify.verify.title': 'ÉCHEC de la vérification OPBS',
  'main.notify.verify.body':
    '{count} image(s) ont échoué à la vérification dans {dir}. La restauration peut être impossible.',

  'main.notify.scrub.title': 'ÉCHEC de la vérification des données OPBS',
  'main.notify.scrub.body':
    '{count} image(s) échouent encore à la vérification des données dans {dir} après {repaired} réparation(s) de parité. La restauration peut être impossible.',

  'main.notify.migrateDrill.title': 'ÉCHEC de la simulation de migration OPBS',
  'main.notify.migrateDrill.body': 'La simulation du plan de migration pour {name} a échoué : {error}',

  'main.notify.imageProtection.title': 'ÉCHEC de la protection des images OPBS',
  'main.notify.imageVerify.title': 'ÉCHEC de la vérification des images OPBS',

  'main.notify.headlessVerify.title': 'Vérification OPBS',
  'main.notify.headlessVerify.ok': 'Vérifié : {blocks} bloc(s) contrôlés avec succès.',
  'main.notify.headlessVerify.failedDetailed': 'Échec de la vérification : {error}.',
  'main.notify.headlessVerify.failed': 'Échec de la vérification : {error}',
  'main.notify.headlessVerify.noFrameData': 'aucune donnée de trame dans l’image',
  'main.notify.headlessVerify.encrypted':
    'Cette image est chiffrée. Ouvrez-la dans OPBS pour la vérifier avec une phrase secrète.',
  'main.notify.headlessVerify.unreadable': 'Impossible de lire l’image : {error}',

  'main.notify.drill.fsValidationFailed': 'échec de la validation du système de fichiers',
  'main.notify.drill.restoreFailed': 'échec de la restauration',

  'main.shell.fileType': '{product} Image disque',
  'main.shell.openVerb': 'Explorer avec OPBS',
  'main.shell.browseVerb': 'Explorer les fichiers avec OPBS',
  'main.shell.mountVerb': 'Monter avec OPBS',
  'main.shell.restoreVerb': 'Restaurer avec OPBS',
  'main.shell.verifyVerb': 'Vérifier avec OPBS',
  'main.shell.unmountDriveVerb': 'Démonter le lecteur d’image OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'Aucune image OPBS n’est montée sur le lecteur {drive}.'
};
