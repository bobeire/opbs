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
  'toast.error.body': 'Erreur inconnue',

  // Settings
  'settings.title': 'Paramètres',
  'settings.appearance': 'Apparence',
  'settings.theme.system': 'Comme Windows',
  'settings.theme.light': 'Clair',
  'settings.theme.dark': 'Sombre',
  'settings.interfaceView': 'Vue de l’interface',
  'settings.interfaceView.help':
    'Avancée est la vue complète actuelle. Standard affiche une page d’accueil et une barre latérale plus courtes. Choisissez une vue, puis utilisez Enregistrer les paramètres pour l’appliquer.',
  'settings.interfaceView.advanced': 'Avancée',
  'settings.interfaceView.standard': 'Standard',
  'settings.language': 'Langue',
  'settings.language.system': 'Valeur par défaut du système',
  'settings.language.english': 'Anglais',
  'settings.language.german': 'Allemand',
  'settings.language.spanish': 'Espagnol',
  'settings.language.chineseSimplified': 'Chinois (simplifié)',
  'settings.language.french': 'Français',
  'settings.language.help':
    'Les langues supplémentaires apparaissent ici lorsque des traductions sont disponibles. Tout ce qui n’est pas traduit s’affiche en anglais.',

  'settings.common.browse': 'Parcourir',
  'settings.common.when': 'Quand exécuter :',
  'settings.common.backupDirectory': 'Dossier de sauvegarde :',
  'settings.common.selectFolder': 'Sélectionner un dossier...',
  'settings.common.testing': 'Test en cours…',
  'settings.common.testConnection': 'Tester la connexion',
  'settings.common.connectionFailed': 'Échec de la connexion : {error}',
  'settings.common.connectionFailedBare': 'Échec de la connexion',
  'settings.common.host': 'Hôte :',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Port :',
  'settings.common.username': 'Nom d’utilisateur :',
  'settings.common.password': 'Mot de passe :',
  'settings.common.remotePath': 'Chemin distant par défaut :',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Image la plus récente',
  'settings.common.allImages': 'Toutes les images',
  'settings.common.unknown': 'inconnu',
  'settings.common.notifyDrillFailure': 'Notifier en cas d’échec d’une simulation',
  'settings.common.imagePassphrase': 'Phrase secrète de l’image (laissez vide si les images ne sont pas chiffrées) :',

  'settings.backupDefaults.title': 'Valeurs par défaut des sauvegardes',
  'settings.backupDefaults.compression': 'Niveau de compression par défaut :',
  'settings.backupDefaults.compression.none': 'Aucune',
  'settings.backupDefaults.compression.fast': 'Rapide',
  'settings.backupDefaults.compression.balanced': 'Équilibré',
  'settings.backupDefaults.compression.best': 'Meilleur',
  'settings.backupDefaults.compression.maximum': 'Maximal',
  'settings.backupDefaults.jobPriority': 'Priorité des tâches de disque :',
  'settings.backupDefaults.jobPriority.normal': 'Normale — priorité par défaut',
  'settings.backupDefaults.jobPriority.belowNormal': 'Inférieure à la normale — garde le PC réactif',
  'settings.backupDefaults.jobPriority.idle': 'Inactive — n’utiliser que le CPU libre',
  'settings.backupDefaults.jobPriority.help':
    'Abaisse la priorité CPU des tâches de sauvegarde, restauration, clonage et simulation de disque pendant leur exécution. Elles peuvent prendre plus de temps si d’autres applications sont occupées ; les données écrites ou enregistrées ne changent pas.',
  'settings.backupDefaults.verify': 'Activer la vérification par défaut',
  'settings.backupDefaults.location': 'Emplacement de sauvegarde par défaut :',

  'settings.logging.title': 'Journalisation',
  'settings.logging.level': 'Niveau de journalisation :',
  'settings.logging.debug': 'Débogage',
  'settings.logging.info': 'Information',
  'settings.logging.warn': 'Avertissement',
  'settings.logging.error': 'Erreur',

  'settings.retention.title': 'Rétention',
  'settings.retention.autoCleanup': 'Activer le nettoyage automatique des anciennes sauvegardes',
  'settings.retention.keepDays': 'Conserver les sauvegardes pendant (jours) :',
  'settings.retention.keepFull': 'Chaînes complètes à conserver :',
  'settings.retention.keepDeltas': 'Deltas finaux par chaîne :',

  'settings.compaction.title': 'Compactage des chaînes',
  'settings.compaction.afterBackup': 'Compactage automatique après sauvegarde (deltas, 0 = désactivé) :',
  'settings.compaction.help':
    'Lorsqu’une sauvegarde planifiée laisse une chaîne avec au moins ce nombre de deltas, elle est aplatie en une seule image vérifiée avant l’application de la rétention. Les anciens membres de la chaîne sont supprimés une fois la nouvelle image en place. 0 désactive le compactage automatique.',

  'settings.elevation.title': 'Élévation pour les sauvegardes',
  'settings.elevation.help':
    'Les sauvegardes nécessitent un accès brut au disque et VSS, ce qui exige une élévation. Enregistrez la tâche Helper d’OPBS une fois : les sauvegardes et les sauvegardes planifiées s’exécutent ensuite avec élévation, sans invite UAC.',
  'settings.elevation.registered': 'La tâche Helper d’OPBS est enregistrée. Les sauvegardes s’exécutent sans invite UAC.',
  'settings.elevation.notRegistered':
    'Non enregistrée — chaque sauvegarde déclenche une invite UAC. Les sauvegardes planifiées à 2 h du matin échoueront si personne n’est devant la machine.',
  'settings.elevation.registering': 'Enregistrement...',
  'settings.elevation.register': 'Enregistrer la tâche Helper (UAC unique)',
  'settings.elevation.registrationFailed': 'Échec de l’enregistrement',

  'settings.verification.title': 'Vérification planifiée',
  'settings.verification.help':
    'Vérifie les images selon une planification pendant que l’application est ouverte (aucune élévation nécessaire). Pour des vérifications ou sauvegardes sans interface toujours actives, enregistrez plutôt une tâche du Planificateur de tâches Windows depuis la CLI.',
  'settings.verification.enable': 'Activer la vérification planifiée',
  'settings.verification.images': 'Images à vérifier :',
  'settings.verification.notifyFailure': 'Notifier en cas d’échec de vérification',

  'settings.drill.title': 'Simulations de restauration planifiées',
  'settings.drill.helpBefore':
    'Restaure périodiquement la sauvegarde non chiffrée la plus récente d’un dossier sur un disque de test, la relit depuis le disque et valide les systèmes de fichiers. Cela prouve de bout en bout que « les restaurations fonctionnent » : la restauration est la partie qu’on ne découvre qu’au pire moment. ',
  'settings.drill.helpStrong': 'Destructif :',
  'settings.drill.helpAfter':
    ' le disque cible est écrasé, dédiez donc un disque de test dont vous pouvez perdre le contenu.',
  'settings.drill.enable': 'Activer les simulations de restauration planifiées',
  'settings.drill.directoryPlaceholder':
    'Sélectionnez le dossier contenant l’image à tester...',
  'settings.drill.passphrasePlaceholder':
    'Permet de tester des images chiffrées',
  'settings.drill.passphraseAria': 'Phrase secrète de l’image pour les simulations planifiées',
  'settings.drill.target': 'Disque cible (de test) — sera écrasé :',
  'settings.drill.diskOption': 'Disque {index} — {model} ({size})',
  'settings.drill.verifyBeforeWrite': 'Vérifier la chaîne avant d’écrire',

  'settings.migrateDrill.title': 'Simulations de migration planifiées',
  'settings.migrateDrill.helpBefore':
    'Construit périodiquement un plan de migration à blanc (',
  'settings.migrateDrill.helpMid':
    ' — la même chose que le fait l’assistant de migration) à partir de l’image de sauvegarde la plus récente d’un dossier, pour le profil que vous indiquez ci-dessous. ',
  'settings.migrateDrill.helpStrong': 'Lecture seule :',
  'settings.migrateDrill.helpAfter':
    ' rien n’est jamais écrit — la simulation prouve seulement que l’image produit encore un plan complet et sans refus tant qu’elle reste une sauvegarde depuis laquelle migrer serait possible.',
  'settings.migrateDrill.enable': 'Activer les simulations de migration planifiées',
  'settings.migrateDrill.profile': 'Profil à planifier :',
  'settings.migrateDrill.profilePlaceholder':
    'p. ex. rober (un utilisateur sous Users/ dans l’image)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Permet de planifier sur des images chiffrées',
  'settings.migrateDrill.passphraseAria':
    'Phrase secrète de l’image pour les simulations de migration',
  'settings.migrateDrill.lastPassed': 'Dernière simulation : RÉUSSIE — {at}',
  'settings.migrateDrill.lastFailed': 'Dernière simulation : ÉCHEC — {at}',
  'settings.migrateDrill.none': 'Aucune simulation de migration enregistrée pour l’instant.',
  'settings.migrateDrill.plannedFiles': ' — {count} fichier(s) prévus',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Vérification des données planifiée',
  'settings.scrub.helpBefore':
    'Auto-réparation contre la dégradation des bits : relit chaque bloc de chaque image selon une planification et reconstruit les blocs corrompus à partir du fichier de parité XOR (',
  'settings.scrub.helpAfter':
    ') écrit automatiquement après chaque sauvegarde. Un bloc est réparé — pas seulement signalé — dès que la parité existe.',
  'settings.scrub.enable': 'Activer la vérification des données planifiée',
  'settings.scrub.folderPlaceholder':
    'Sélectionnez le dossier contenant les images à vérifier...',
  'settings.scrub.scope': 'Portée :',
  'settings.scrub.scopeAll': 'Toutes les images',
  'settings.scrub.scopeNewest': 'Image la plus récente uniquement',
  'settings.scrub.repair':
    'Réparer les blocs corrompus avec la parité si disponible',
  'settings.scrub.notifyFailure':
    'Notifier quand la vérification signale encore des échecs',

  'settings.imageProtection.title': 'Protection des images',
  'settings.imageProtection.helpBefore':
    'Surveillance optionnelle d’un dépôt OPBS (pas un simple dossier de sauvegarde). Une sentinelle rapide et en lecture seule contrôle le journal signé et les métadonnées des fichiers au démarrage et à intervalle régulier ; une vérification complète planifiée ',
  'settings.imageProtection.helpAfter':
    ' lit les images et calcule leurs empreintes. Rien ici ne répare, ne déverrouille, n’élague ni ne supprime quoi que ce soit.',
  'settings.imageProtection.enable': 'Activer la protection des images',
  'settings.imageProtection.repoDir': 'Dossier du dépôt :',
  'settings.imageProtection.repoPlaceholder':
    'Sélectionnez le dépôt OPBS à surveiller...',
  'settings.imageProtection.interval':
    'Intervalle de contrôle rapide (minutes, 5–1440) :',
  'settings.imageProtection.cron': 'Cron de vérification complète :',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (chaque jour à 03:00)',
  'settings.imageProtection.passphrase':
    'Phrase secrète du dépôt (uniquement pour les dépôts à phrase secrète) :',
  'settings.imageProtection.passphraseAria':
    'Phrase secrète du dépôt de protection des images',
  'settings.imageProtection.notifyFailure':
    'Me notifier si un contrôle échoue (utilise les paramètres de notification)',
  'settings.imageProtection.checking': 'Vérification…',
  'settings.imageProtection.checkNow': 'Vérifier maintenant (rapide)',
  'settings.imageProtection.checkOk':
    'Dernier contrôle OK — {files} fichier(s) vérifiés, séquence du journal {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Dernier contrôle OK — {files} fichier(s) vérifiés, séquence du journal {seq} (référence actualisée).',
  'settings.imageProtection.checkFailed':
    'Dernier contrôle ÉCHEC — {count} problème(s).',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Cloud (S3)',
  'settings.s3.helpBefore': 'Identifiants pour sauvegarder vers des destinations ',
  'settings.s3.helpMid':
    '. L’URI de destination dans l’assistant de sauvegarde détermine toujours le bucket et le préfixe écrits ; le profil ici fournit les clés d’accès, la région et le point de terminaison. Toute variable d’environnement ',
  'settings.s3.helpAfter':
    ' est prioritaire lorsqu’elle est définie.',
  'settings.s3.region': 'Région :',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Point de terminaison (facultatif, personnalisé/compatible S3) :',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Bucket par défaut :',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Préfixe par défaut :',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'ID de clé d’accès :',
  'settings.s3.accessKeyAria': 'ID de clé d’accès S3',
  'settings.s3.secretKey': 'Clé d’accès secrète :',
  'settings.s3.secretKeyAria': 'Clé d’accès secrète S3',
  'settings.s3.forcePathStyle':
    'Forcer les requêtes de style chemin (MinIO et la plupart des points de terminaison compatibles S3)',
  'settings.s3.objectLock': 'Mode Object Lock (WORM) :',
  'settings.s3.objectLockOff': 'Désactivé',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (contournable par les administrateurs)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (ne peut pas être raccourci)',
  'settings.s3.retention': 'Rétention du verrouillage (jours) :',
  'settings.s3.hintBefore': 'Lorsqu’elle est définie, chaque objet téléversé vers une destination ',
  'settings.s3.hintMid':
    ' (images, fichiers annexes, envois manuels de chaînes) porte les en-têtes de rétention S3 Object Lock et devient indélébile et non modifiable dans S3 pendant la durée de rétention — ',
  'settings.s3.hintStrong': 'un vrai WORM',
  'settings.s3.hintAfter':
    ', même face à un administrateur local. Le bucket doit avoir Object Lock activé (avec ou sans rétention par défaut) ; sinon le téléversement échoue avec une erreur S3.',
  'settings.cloud.connectedKeys':
    'Connecté — {count} clé(s) listée(s) à l’emplacement par défaut.',
  'settings.cloud.connectedFiles':
    'Connecté — {count} fichier(s) listé(s) à l’emplacement par défaut.',

  'settings.sftp.title': 'Cloud (SFTP)',
  'settings.sftp.helpBefore': 'Identifiants pour sauvegarder vers des destinations ',
  'settings.sftp.helpMid':
    '. L’URI de destination dans l’assistant de sauvegarde détermine toujours l’hôte et le dossier ; le profil ici fournit les identifiants et un chemin de secours. Toute variable d’environnement ',
  'settings.sftp.helpAfter':
    ' est prioritaire lorsqu’elle est définie. La clé privée peut être un chemin de fichier PEM.',
  'settings.sftp.privateKey': 'Clé privée (chemin du fichier PEM) :',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Mot de passe SFTP',

  'settings.ftp.title': 'Cloud (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Identifiants pour sauvegarder vers des destinations ',
  'settings.ftp.helpMid1':
    '. L’URI de destination dans l’assistant de sauvegarde détermine toujours l’hôte et le dossier ; le profil ici fournit les identifiants, un chemin de secours et le mode TLS. ',
  'settings.ftp.helpMid2':
    ' est prioritaire sur les variables d’environnement lorsqu’elle est définie. Le FTP simple transmet identifiants et noms de fichiers en clair — préférez ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    ') sauf si le serveur ne prend en charge que d’anciens protocoles. Les images elles-mêmes restent chiffrées en AES-256-GCM dans tous les cas.',
  'settings.ftp.security': 'Sécurité de la connexion :',
  'settings.ftp.helpStrong': 'TLS explicite',
  'settings.ftp.secureExplicit': 'TLS explicite (ftps://, recommandé)',
  'settings.ftp.secureImplicit': 'TLS implicite (port 990)',
  'settings.ftp.securePlain': 'FTP simple (non chiffré)',
  'settings.ftp.passwordAria': 'Mot de passe FTP',

  'settings.notifications.title': 'Notifications',
  'settings.notifications.enable': 'Activer les notifications',
  'settings.notifications.failure': 'Notifier en cas d’échec',
  'settings.notifications.success': 'Notifier en cas de succès',
  'settings.notifications.webhook': 'URL du webhook (facultative) :',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Envoyer les notifications par e-mail',
  'settings.notifications.email.help':
    'L’e-mail utilise les mêmes choix succès/échec que les notifications de bureau et le webhook.',
  'settings.notifications.email.host': 'Serveur SMTP :',
  'settings.notifications.email.port': 'Port SMTP :',
  'settings.notifications.email.secure': 'Utiliser TLS implicite (généralement port 465)',
  'settings.notifications.email.secureHint':
    'Laissez désactivé pour STARTTLS (généralement port 587). Activez-le si votre fournisseur exige une connexion TLS dès le départ.',
  'settings.notifications.email.username': 'Nom d’utilisateur SMTP (facultatif) :',
  'settings.notifications.email.password': 'Mot de passe SMTP :',
  'settings.notifications.email.from': 'Adresse d’expéditeur :',
  'settings.notifications.email.to': 'Adresse de destinataire :',
  'settings.notifications.email.test': 'Envoyer un e-mail de test',
  'settings.notifications.email.testOk': 'E-mail de test envoyé. Consultez la boîte de réception.',

  'settings.errorReporting.title': 'Rapports d’erreurs',
  'settings.errorReporting.help':
    'Participez volontairement à l’envoi de rapports de plantage et d’erreur anonymes. Les chemins de fichiers locaux sont retirés des traces de pile avant que quoi que ce soit ne quitte cette machine.',
  'settings.errorReporting.enable': 'Envoyer des rapports d’erreurs anonymes',
  'settings.errorReporting.endpoint': 'URL du point de terminaison des rapports d’erreurs :',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Les rapports sont regroupés et envoyés en JSON. Laissez vide pour journaliser les erreurs uniquement en local.',

  'settings.fileAssociations.title': 'Associations de fichiers',
  'settings.fileAssociations.help':
    'Enregistre OPBS comme gestionnaire Windows des images de sauvegarde .opbs. Cela active le menu contextuel (parcourir, monter, restaurer, vérifier) et l’ouverture par double-clic. Les changements s’appliquent immédiatement et persistent entre les mises à jour.',
  'settings.fileAssociations.enable': 'Associer les images .opbs à OPBS',

  'settings.startup.title': 'Démarrage',
  'settings.startup.adkPrompt': 'Afficher l’invite Windows ADK au démarrage',
  'settings.startup.adkHelp':
    'L’invite Windows ADK propose d’installer le ADK nécessaire pour créer des supports de récupération. Si vous ne faites que sauvegarder, parcourir et restaurer des images, vous pouvez désactiver l’invite ici.',
  'settings.startup.checkUpdates': 'Rechercher des mises à jour au démarrage',
  'settings.startup.checkUpdatesHelp':
    'Lorsque c’est activé, OPBS recherche discrètement de nouvelles versions au démarrage et en télécharge une en arrière-plan pour l’installer à la fermeture. Lorsque c’est désactivé, OPBS ne contacte jamais GitHub de lui-même — pas de contrôle au démarrage et pas de notification d’erreur si un pare-feu le bloque. Le bouton « Rechercher des mises à jour » fonctionne toujours. Prend effet au prochain lancement.',

  'settings.settingsBackup.title': 'Sauvegarde des paramètres',
  'settings.settingsBackup.help':
    'Exportez vos paramètres et vos sauvegardes planifiées dans un fichier JSON, ou restaurez-les depuis une exportation précédente.',
  'settings.settingsBackup.export': 'Exporter les paramètres',
  'settings.settingsBackup.import': 'Importer les paramètres',
  'settings.settingsBackup.exported': 'Exporté vers {path}',
  'settings.settingsBackup.exportFailed': 'Échec de l’exportation',
  'settings.settingsBackup.imported': 'Paramètres importés.',
  'settings.settingsBackup.importFailed': 'Échec de l’importation',

  'settings.save': 'Enregistrer les paramètres'
};
