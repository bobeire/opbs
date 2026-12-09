/**
 * French translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const fr: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Chargement…',
  'app.footer.advancedView': 'Vue avancée',
  'app.footer.checkForUpdates': 'Rechercher des mises à jour',
  'app.recovery.interrupted.title': 'Une restauration a été interrompue',
  'app.recovery.interrupted.targetDisk': 'disque {index}',
  'app.recovery.interrupted.targetFallback': 'sa cible',
  'app.recovery.interrupted.body':
    'Une restauration de {image} vers {target} a commencé mais ne s’est pas terminée. Cette cible est peut-être partiellement écrite et Windows pourrait ne pas démarrer. Rien n’a été modifié maintenant — relancez la restauration depuis la page Restaurer quand vous êtes prêt.',
  'app.recovery.interrupted.started': 'Démarrée {time}',
  'app.recovery.earlier.titlePrefix': 'Précédent : restauration depuis l’environnement de récupération ',
  'app.recovery.earlier.finished': 'terminée',
  'app.recovery.earlier.finishedOneWarning': 'terminée avec 1 avertissement',
  'app.recovery.earlier.finishedWarnings': 'terminée avec {count} avertissements',
  'app.recovery.earlier.failedTitle': 'Précédent : la restauration depuis l’environnement de récupération a échoué',
  'app.recovery.history.when': 'Cette restauration a été exécutée {when} — avant cette session. ',
  'app.recovery.history.generic':
    'Il s’agit du rapport d’une restauration antérieure, pas de ce que vous venez d’exécuter. ',
  'app.recovery.logNote': ' Journal complet : {path}.',
  'app.recovery.earlier.reportedMessages':
    'Voici les messages rapportés par l’environnement de récupération :',
  'app.recovery.earlier.completed': 'Elle s’est terminée avec succès.',
  'app.recovery.earlier.didNotComplete': 'Elle ne s’est pas terminée',
  'app.recovery.earlier.exitCode': ' (code de sortie {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Réessayez la restauration ou exécutez-la depuis le support de récupération.',

  // Navigation
  'nav.home': 'Accueil',
  'nav.dashboard': 'Tableau de bord',
  'nav.newBackup': 'Nouvelle sauvegarde',
  'nav.filesAndFolders': 'Fichiers et dossiers',
  'nav.fileBackups': 'Sauvegardes de fichiers',
  'nav.restore': 'Restaurer',
  'nav.migrate': 'Migrer',
  'nav.partitionCopy': 'Copie de partition',
  'nav.diskTools': 'Outils de disque',
  'nav.repositories': 'Dépôts',
  'nav.schedules': 'Planifications',
  'nav.configBuilder': 'Générateur de configuration',
  'nav.browseFiles': 'Parcourir les fichiers',
  'nav.recoveryMedia': 'Support de récupération',
  'nav.volumeShadowCopy': 'Copies instantanées',
  'nav.network': 'Réseau',
  'nav.logs': 'Journaux',
  'nav.settings': 'Paramètres',
  'nav.running': 'En cours',

  // Home
  'home.title': 'Accueil',
  'home.intro': 'Commencez par une sauvegarde, restaurez des fichiers depuis une image ou créez un support de récupération. Tout le reste reste disponible dans la vue avancée.',
  'home.dateUnavailable': 'date indisponible',
  'home.destinations.none': 'Aucune destination de sauvegarde listée pour l’instant',
  'home.destinations.reachable': '{reachable} destination(s) accessible(s) sur {total}',
  'home.card.backup.title': 'Sauvegarder maintenant',
  'home.card.backup.body': 'Choisissez quoi capturer et où stocker l’image.',
  'home.card.files.title': 'Sauvegarder fichiers et dossiers',
  'home.card.files.body': 'Conservez des versions datées et chiffrées des fichiers choisis dans un dépôt.',
  'home.card.restore.title': 'Restaurer des fichiers',
  'home.card.restore.body': 'Choisissez une image et suivez les étapes de restauration.',
  'home.card.browse.title': 'Parcourir une image',
  'home.card.browse.body': 'Explorez une image ou montez-la comme lecteur.',
  'home.card.media.title': 'Support de récupération',
  'home.card.media.body': 'Créez un support pour restaurer hors de Windows.',
  'home.overview.title': 'Aperçu des sauvegardes',
  'home.overview.checking': 'Vérification de la liste des sauvegardes…',
  'home.overview.unavailable': 'La liste des sauvegardes n’est pas disponible pour le moment. Vous pouvez toujours lancer une sauvegarde ou une restauration.',
  'home.overview.latest': 'Dernière image listée',
  'home.overview.destinations': 'Destinations',
  'home.overview.destinationsHint': 'D’après la vérification actuelle des destinations.',
  'home.overview.none.before': 'Aucune sauvegarde listée pour l’instant. Commencez par ',
  'home.overview.none.after': ' ci-dessus.',
  'home.modeNote.before': 'Besoin de planifications, d’outils de disque ou d’autres contrôles ? Utilisez ',
  'home.modeNote.advanced': 'Vue avancée',
  'home.modeNote.after': ' en bas de la barre latérale.',

  // Logs
  'logs.title': 'Journaux',
  'logs.refresh': 'Actualiser',
  'logs.back': 'Retour',
  'logs.openFolder': 'Ouvrir le dossier',
  'logs.saveLog': 'Enregistrer le journal',
  'logs.folder': 'Dossier des journaux :',
  'logs.saved': 'Journal enregistré dans {path}',
  'logs.error.save': 'Échec de l’enregistrement du journal',
  'logs.error.folder': 'Échec de l’ouverture du dossier des journaux',
  'logs.error.list': 'Échec de la liste des journaux',
  'logs.error.read': 'Échec de la lecture du journal',
  'logs.empty': 'Aucun fichier de journal pour l’instant',
  'logs.loading': 'Chargement…',
  'logs.selectFile': 'Sélectionnez un fichier de journal',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK introuvable',
  'adkPrompt.body': 'OPBS utilise le Windows ADK pour créer des supports de récupération, et il n’est pas encore installé sur ce PC.',
  'adkPrompt.installing.body': 'Téléchargement et installation du ADK (Outils de déploiement + module WinPE). Confirmez l’invite UAC puis attendez — cela télécharge environ un gigaoctet et peut prendre plusieurs minutes.',
  'adkPrompt.error.install': 'L’installation du ADK a échoué.',
  'adkPrompt.install': 'Installer maintenant',
  'adkPrompt.dontShowAgain': 'Ne plus afficher',
  'adkPrompt.later': 'Plus tard',
  'adkPrompt.installing': 'Installation…',
  'adkPrompt.retry': 'Réessayer',

  // Passphrase input
  'passphrase.aria': 'Phrase secrète',
  'passphrase.hide': 'Masquer la phrase secrète',
  'passphrase.show': 'Afficher la phrase secrète',
  'passphrase.confirmPlaceholder': 'Saisissez à nouveau pour confirmer',
  'passphrase.confirmAria': 'Confirmer la phrase secrète',
  'passphrase.status.incomplete': 'Saisissez à nouveau la phrase secrète pour confirmer.',
  'passphrase.status.match': 'Les phrases secrètes correspondent.',
  'passphrase.status.mismatch': 'Les phrases secrètes ne correspondent pas.',

  // Splash screen
  'splash.status': 'Chargement des disques et des données de sauvegarde…',

  // Toast host
  'toast.checking.title': 'Recherche de mises à jour…',
  'toast.checking.body': 'Contact de GitHub releases.',
  'toast.available.title': 'Mise à jour v{version} disponible',
  'toast.available.body': 'Téléchargement en arrière-plan — vous pouvez continuer à travailler.',
  'toast.upToDate.title': 'Vous êtes à jour',
  'toast.upToDate.body': 'OPBS v{version} est la dernière version.',
  'toast.downloaded.title': 'Mise à jour prête à installer',
  'toast.downloaded.body': 'OPBS v{version} a été téléchargé. Redémarrez pour l’appliquer, ou cliquez ici pour l’installer maintenant.',
  'toast.error.title': 'Échec de la recherche de mises à jour',
  'toast.error.body': 'Erreur inconnue'
};
