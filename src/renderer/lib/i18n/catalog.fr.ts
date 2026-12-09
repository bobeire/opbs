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

  'settings.save': 'Enregistrer les paramètres',

  // Backup
  'backup.action.cancel': 'Annuler',
  'backup.action.next': 'Suivant',
  'backup.action.back': 'Retour',
  'backup.action.delete': 'Supprimer',
  'backup.action.retry': 'Réessayer',
  'backup.action.clear': 'Effacer',
  'backup.action.done': 'Terminé',
  'backup.action.use': 'Utiliser',
  'backup.action.browse': 'Parcourir',
  'backup.action.startBackup': 'Démarrer la sauvegarde',

  'backup.title': 'Créer une nouvelle sauvegarde',
  'backup.step.source': 'Sélectionner le disque source',
  'backup.step.destination': 'Sélectionner la destination',
  'backup.step.options': 'Options de sauvegarde',
  'backup.summary.title': 'Résumé de la sauvegarde',

  'backup.phase.snapshotting': 'Création de l’instantané',
  'backup.phase.backingUp': 'Sauvegarde en cours',
  'backup.phase.verifying': 'Vérification de l’image',
  'backup.phase.finalizing': 'Finalisation',
  'backup.phase.completed': 'Terminé',
  'backup.phase.error': 'Erreur',
  'backup.phase.preparing': 'Préparation...',

  'backup.bitlocker.label': 'BitLocker :',
  'backup.bitlocker.checking': 'Vérification du statut…',
  'backup.bitlocker.none': 'Aucun volume BitLocker trouvé.',
  'backup.bitlocker.checkedWithNotesOne': '1 volume vérifié — voir les notes ci-dessous.',
  'backup.bitlocker.checkedWithNotesMany': '{count} volumes vérifiés — voir les notes ci-dessous.',
  'backup.bitlocker.checkedOkOne': '1 volume vérifié — aucun problème détecté.',
  'backup.bitlocker.checkedOkMany': '{count} volumes vérifiés — aucun problème détecté.',
  'backup.bitlocker.needsElevation': 'Droits d’administrateur requis pour lire le statut.',
  'backup.bitlocker.checkElevated': 'Vérifier (une invite UAC)',
  'backup.bitlocker.notChecked': 'Non vérifié',
  'backup.bitlocker.statusFailed': 'La vérification du statut BitLocker a échoué.',
  'backup.bitlocker.locked':
    '{letter} : est verrouillé par BitLocker — déverrouillez-le (Outils de disque) avant d’en faire l’image.',
  'backup.bitlocker.encrypted':
    '{letter} : est chiffré ({conversion}) — activez le chiffrement de la sauvegarde (phrase secrète) à l’étape des options pour que les clés de récupération soient enregistrées avec la sauvegarde.',
  'backup.bitlocker.noRecoveryProtector':
    '{letter} : n’a pas de protecteur par mot de passe de récupération, OPBS ne peut donc pas enregistrer de clé de récupération pour lui.',
  'backup.bitlocker.unlockedNotEncrypted':
    '{letter} : déverrouillé et non chiffré — aucune action nécessaire.',
  'backup.bitlocker.unlocked': '{letter} : déverrouillé — aucune action nécessaire.',

  'backup.source.loading': 'Chargement des disques...',
  'backup.source.allDisks':
    'Sauvegarder tout le système (tous les disques, toutes les partitions) vers une destination',
  'backup.source.allDisksHint':
    'Sauvegarde centrale : chaque disque avec partitions ({count} disponibles) est imagé séquentiellement vers la destination que vous choisirez ensuite.',
  'backup.source.virtualDisk': 'Disque virtuel :',
  'backup.source.change': 'Modifier…',
  'backup.source.useDiskInstead': 'Utiliser un disque à la place',
  'backup.source.pickVhd': 'Sauvegarder depuis un fichier VHD/VHDX…',
  'backup.source.vhdHint':
    'Toutes les partitions du disque virtuel sont capturées — la disposition du fichier est lue au début de la sauvegarde (attaché en écriture protégée, puis détaché).',
  'backup.source.vhdDialogTitle': 'Sélectionner un disque virtuel à sauvegarder',
  'backup.source.vhdFilterVirtual': 'Disques virtuels',
  'backup.source.vhdFilterAll': 'Tous les fichiers',
  'backup.source.loadProfile': 'Charger un profil :',
  'backup.source.chooseProfile': 'Choisir une configuration enregistrée…',
  'backup.source.imageEntireDisk': 'Imager tout ce disque',
  'backup.source.size': 'Taille : {size}',
  'backup.source.partitions': 'Partitions : {count}',
  'backup.source.partitionSelect': 'Sélectionner les partitions à sauvegarder',
  'backup.source.partitionFallback': 'Partition {index}',

  'backup.profile.missingDisk':
    'Le profil « {name} » référence le disque {index}, absent de cette machine.',
  'backup.profile.applied': 'Profil « {name} » appliqué.',
  'backup.profile.saved': 'Profil « {name} » enregistré.',
  'backup.profile.enterName': 'Saisissez un nom de profil.',
  'backup.profile.physicalOnly':
    'Les profils enregistrent des sources de disque physiques — sélectionnez un disque au lieu d’un fichier VHD/VHDX.',
  'backup.profile.singleDisk':
    'Les profils enregistrés sauvegardent un seul disque (c’est ce que le planificateur exécute). Réduisez à un disque pour enregistrer un profil, ou lancez la sauvegarde multi-disques directement.',
  'backup.profile.selectSourceAndDest': 'Sélectionnez d’abord un disque source et une destination.',
  'backup.profile.selectPartition': 'Sélectionnez au moins une partition à sauvegarder.',
  'backup.profile.passphraseMismatch':
    'Les phrases secrètes ne correspondent pas — saisissez-les à nouveau pour confirmer.',
  'backup.profile.saveFailed': 'Impossible d’enregistrer le profil.',
  'backup.profile.namePlaceholder': 'Nom du profil, p. ex. Poste hebdomadaire',
  'backup.profile.saveButton': 'Enregistrer comme profil',
  'backup.profile.saveLabel': 'Enregistrer comme profil :',
  'backup.profile.reuseHint': 'Réutilisez cette configuration plus tard depuis la première étape.',

  'backup.destination.label': 'Destination :',
  'backup.destination.placeholder':
    'Dossier local, s3://bucket/prefix ou sftp://user@host/path',
  'backup.destination.hideNetwork': 'Masquer les partages réseau',
  'backup.destination.browseNetwork': 'Parcourir le réseau…',
  'backup.destination.protocolNoteBefore': 'Utilisez ',
  'backup.destination.protocolNoteMid': ' ou ',
  'backup.destination.protocolNoteAfter':
    ' pour envoyer l’image terminée avec les identifiants cloud configurés dans les Paramètres.',
  'backup.destination.imageName': 'Nom de l’image :',
  'backup.destination.imageNamePlaceholder': 'Laissez vide pour opbs-diskN-<date>.opbs',
  'backup.destination.imageNoteBefore': 'Nom de base du fichier image. ',
  'backup.destination.imageNoteAfterExt':
    ' est ajouté automatiquement ; les images multi-volumes ajoutent ',
  'backup.destination.imageNoteComma': ', ',
  'backup.destination.imageNoteAfterSuffixes': ', … suffixes.',
  'backup.destination.repoLabel': 'Dépôt immuable :',
  'backup.destination.repoSelectTitle': 'Sélectionner un dépôt OPBS',
  'backup.destination.repoInvalid':
    'Ce n’est pas un dépôt OPBS — initialisez-en un d’abord dans la vue Dépôts.',
  'backup.destination.s3Invalid': 'Saisissez un emplacement s3://bucket/prefix.',
  'backup.destination.useRepo': 'Utiliser un dépôt…',
  'backup.destination.openS3': 'Ouvrir le dépôt S3',
  'backup.destination.lockDays': 'Verrouillage (jours) :',
  'backup.destination.s3NoteBefore': 'L’image est téléversée vers ',
  'backup.destination.s3NoteAfter':
    ' dans S3 et journalisée comme immuable pendant {days} jour(s). Suivez-la dans la vue Dépôts.',
  'backup.destination.localNoteBefore': 'L’image va dans ',
  'backup.destination.localNoteAfter':
    ', est protégée en écriture et journalisée comme immuable pendant {days} jour(s). Suivez-la dans la vue Dépôts.',
  'backup.destination.noRepoNoteBefore':
    'Stockez les sauvegardes dans un dépôt signé en ajout seul — les images sont protégées en écriture et verrouillées dans le temps, et ',
  'backup.destination.noRepoNoteAfter': ' détecte les modifications ou suppressions.',

  'backup.options.compressionLevel': 'Niveau de compression :',
  'backup.options.compression0': 'Aucune — la plus rapide, sans compression',
  'backup.options.compression1': 'Rapide — ~200 Mo/s, compression légère',
  'backup.options.compression3': 'Équilibrée — ~100 Mo/s, bon taux (par défaut)',
  'backup.options.compression6': 'Meilleure — ~40 Mo/s, compression élevée',
  'backup.options.compression9': 'Maximale — ~15 Mo/s, taille minimale',
  'backup.options.compressionHint':
    'Les niveaux plus élevés produisent des images plus petites mais prennent plus de temps. Avec zstd natif, « Équilibrée » maintient généralement plus de 100 Mo/s sur du matériel moderne.',
  'backup.options.compressionMethod': 'Méthode de compression :',
  'backup.options.methodZstd': 'Zstandard (zstd)',
  'backup.options.methodDeflate': 'Deflate (zlib)',
  'backup.options.methodHint':
    'Zstandard compresse plus vite et généralement plus fort ; deflate est la solution de repli classique.',
  'backup.options.compressionThreads': 'Threads de compression :',
  'backup.options.threadsHint':
    '1+ parallélise la compression sur plusieurs threads de travail (0 désactive).',
  'backup.options.advanced': 'Options avancées',
  'backup.options.readLanes': 'Voies de lecture chevauchées (expérimental) :',
  'backup.options.lane1': '1 - une lecture à la fois (par défaut)',
  'backup.options.lane2': '2 - deux lectures en cours',
  'backup.options.lane4': '4 - quatre lectures en cours',
  'backup.options.lane8': '8 - huit lectures en cours',
  'backup.options.lanesHint':
    'Garde plusieurs lectures de la source en cours pendant que les trames sont écrites dans l’ordre. Optionnel : pas encore mesuré hors du projet, et le pool de threads d’E/S de Node ne peut servir que quatre lectures à la fois, donc les valeurs supérieures à 4 font surtout la queue.',
  'backup.options.vssConsistency': 'Cohérence de l’instantané VSS :',
  'backup.options.vssApplication':
    'Cohérente avec les applications (par défaut, coordonne avec les writers)',
  'backup.options.vssCrash': 'Cohérente après plantage (plus rapide, sans coordination des writers)',
  'backup.options.vssHint':
    'Les instantanés cohérents après plantage sautent les métadonnées/la coordination des writers VSS et peuvent être plus rapides, mais ne sont pas cohérents avec les applications compatibles VSS (par exemple les bases de données). À utiliser comme option avancée lorsque la coordination des writers est lente ou inutile.',
  'backup.options.verify': 'Vérifier la sauvegarde à la fin',
  'backup.options.usedData': 'Ne sauvegarder que les données utilisées (ignorer l’espace libre)',
  'backup.options.usedDataHint':
    'Lit la carte d’allocation du système de fichiers (NTFS, FAT32, exFAT) pour ignorer entièrement l’espace libre — un disque de 256 Go presque vide est sauvegardé en quelques Go au lieu du disque entier.',
  'backup.options.liveFallback':
    'Sauvegarder sans instantané quand Windows ne peut pas figer un volume',
  'backup.options.liveFallbackHint':
    'Normalement OPBS s’arrête quand Windows ne peut pas créer de copie instantanée, car l’image n’aurait pas de point unique dans le temps et pourrait être restaurée comme un système de fichiers qui semble corrompu alors que chaque bloc se vérifie. Activez ceci uniquement pour une clé USB ou un volume qu’un VSS sain refuse d’instantanéiser (par exemple un périphérique flash qui renvoie 0x8004230c). Les volumes concernés sont capturés en direct, avec un avertissement qui les nomme ; le reste est figé normalement.',
  'backup.options.usn': 'Journal USN (lire uniquement les blocs modifiés pour les incrémentales)',
  'backup.options.usnHint':
    'Demande à NTFS quels fichiers ont changé depuis la dernière sauvegarde et lit seulement leurs blocs. Si le journal est indisponible ou incertain, la sauvegarde lit tout silencieusement, donc c’est toujours sûr — juste plus rapide quand ça fonctionne.',
  'backup.options.usnThreshold': 'Seuil de balayage complet USN (%) :',
  'backup.options.noLimit': 'Sans limite',
  'backup.options.usnThresholdHint':
    'Quand le journal signale plus de cette proportion d’une partition comme modifiée, tous les blocs sont lus (0-100 ; vide = jamais de repli).',
  'backup.options.incremental': 'Sauvegarde incrémentale (blocs modifiés uniquement)',
  'backup.options.baseImage': 'Base : {name}',
  'backup.options.noBaseImage':
    'Aucune image existante trouvée - cette exécution sera une sauvegarde complète.',
  'backup.options.resume': 'Reprendre une sauvegarde interrompue si elle existe',
  'backup.options.resumeHint':
    'Si une sauvegarde précédente vers cette destination a été interrompue, ses partitions terminées sont conservées et l’exécution reprend là où elle s’est arrêtée au lieu de recommencer. Fonctionne uniquement pour les destinations locales.',
  'backup.options.passphrase': 'Phrase secrète de chiffrement :',
  'backup.options.passphrasePlaceholder': 'Laissez vide pour ne pas chiffrer',
  'backup.options.passphraseAria': 'Phrase secrète de chiffrement',
  'backup.options.passphraseConfirmAria': 'Confirmer la phrase secrète de chiffrement',
  'backup.options.passphraseHint':
    'AES-256-GCM par bloc. La phrase secrète est requise pour vérifier ou restaurer cette sauvegarde.',

  'backup.summary.virtualSource': 'Source : fichier de disque virtuel',
  'backup.summary.file': 'Fichier : {path}',
  'backup.summary.allPartitions': 'Partitions : toutes (résolues à l’attachement du fichier)',
  'backup.summary.entireSystem': 'Source : système entier ({count} disques)',
  'backup.summary.noneFound': 'aucun trouvé',
  'backup.summary.selectedDisks': 'Source : {count} disques sélectionnés (disques entiers)',
  'backup.summary.disks': 'Disques : {models}',
  'backup.summary.sourceDisk': 'Disque source : {model}',
  'backup.summary.partitions': 'Partitions : {count}',
  'backup.summary.destination': 'Destination : {path}',
  'backup.summary.compression': 'Compression : niveau {level} ({method}{threads})',
  'backup.summary.readLanes': 'Voies de lecture : {value}',
  'backup.summary.lanesExperimental': '{count} lectures chevauchées (expérimental)',
  'backup.summary.lanesSequential': '1 (séquentiel)',
  'backup.summary.verification': 'Vérification : {value}',
  'backup.summary.usedData': 'Données utilisées uniquement : {value}',
  'backup.summary.liveFallback': 'Repli en capture directe : {value}',
  'backup.summary.usn': 'Journal USN : {value}',
  'backup.summary.incremental': 'Incrémentale : {value}',
  'backup.summary.resume': 'Reprise : {value}',
  'backup.summary.encryption': 'Chiffrement : {value}',
  'backup.state.enabled': 'Activé',
  'backup.state.disabled': 'Désactivé',
  'backup.state.enabledSkipFree': 'Activé (ignore l’espace libre)',
  'backup.state.disabledWholePartition': 'Désactivé (partition entière)',
  'backup.state.liveEnabled': 'Activé (les volumes que VSS refuse sont capturés sans point dans le temps)',
  'backup.state.liveDisabled': 'Désactivé (arrêt si un volume ne peut pas être figé)',
  'backup.state.usnEnabledWithLimit': 'Activé (balayage complet au-delà de {percent} %)',
  'backup.state.usnEnabledNoLimit': 'Activé (sans limite de repli)',
  'backup.state.usnDisabled': 'Désactivé (les incrémentales lisent tout)',
  'backup.state.fullBackup': 'Sauvegarde complète',
  'backup.state.resumeEnabled': 'Activé (continue les sauvegardes interrompues)',
  'backup.state.aes': 'AES-256-GCM',
  'backup.state.none': 'Aucun',
  'backup.state.enabledThreads': ', {count} threads',

  'backup.advice.title': 'Fermez d’abord les applications ouvertes',
  'backup.advice.body':
    'Cette sauvegarde est prise depuis un Windows en cours d’exécution, elle capture donc un état cohérent après plantage — le même qu’une coupure de courant, pas un arrêt propre. Ce qu’une application était en train d’écrire à ce moment (le cas typique est le profil d’un navigateur) peut revenir inutilisable après une restauration, et Windows peut écarter ce qui semble cassé au premier démarrage. Les documents et applications que vous avez fermés sont intacts.',

  'backup.failure.title': 'Échec de la sauvegarde',
  'backup.failure.tryAgain': 'Réessayer',
  'backup.failure.withoutSnapshot': 'Sauvegarder sans instantané',
  'backup.failure.backToSource': 'Retour à la source',
  'backup.progress.completeTitle': 'Sauvegarde terminée',
  'backup.progress.inProgress': 'Sauvegarde en cours',
  'backup.progress.diskLabel': 'Disque {current} sur {total} : {model}',
  'backup.progress.resuming': 'Reprise d’une sauvegarde interrompue — les partitions déjà terminées sont conservées.',
  'backup.progress.phase': 'Phase : {phase}',
  'backup.progress.percent': 'Progression : {percent} %',
  'backup.progress.verifying': 'Vérification de l’image… {done} / {total} blocs',
  'backup.progress.currentPartition': 'Partition actuelle : {partition}',
  'backup.progress.eta': 'Temps restant : {duration}',
  'backup.progress.readSpeed': 'Vitesse de lecture : {speed}',
  'backup.progress.viewImage': 'Voir l’image',
  'backup.progress.continue': 'Continuer',
  'backup.progress.cancel': 'Annuler la sauvegarde',
  'backup.complete.title': 'Sauvegarde terminée',
  'backup.complete.success': 'Votre sauvegarde a été créée avec succès !',

  'backup.repo.journaled': 'Journalisée : {image} — immuable jusqu’à {until}',
  'backup.repo.anchored': 'journal ancré hors machine jusqu’à la séquence {seq}',
  'backup.error.failed': 'Échec de la sauvegarde',

  'backup.network.scanning': 'Exploration du réseau…',
  'backup.network.emptyBefore': 'Aucune machine trouvée. Saisissez plutôt ci-dessus un chemin UNC ou ',
  'backup.network.emptyAfter': '.',
  'backup.network.noShares': 'Aucun partage.',
  'backup.network.discoveryFailed': 'Échec de la découverte',

  // Restore
  'restore.action.cancel': 'Annuler',
  'restore.action.next': 'Suivant',
  'restore.action.back': 'Retour',
  'restore.action.done': 'Terminé',
  'restore.action.close': 'Fermer',
  'restore.action.browse': 'Parcourir',
  'restore.action.check': 'Vérifier',
  'restore.action.useOneMiB': 'Utiliser 1 MiB',
  'restore.action.restartNow': 'Redémarrer maintenant',
  'restore.action.restartLater': 'Redémarrer plus tard',
  'restore.action.cancelStaged': 'Annuler la restauration préparée',
  'restore.action.details': 'Détails…',
  'restore.action.startRestore': 'Démarrer la restauration',
  'restore.action.startClone': 'Démarrer le clonage',
  'restore.action.chooseDifferentTarget': 'Choisir une autre cible',
  'restore.action.staging': 'Préparation…',
  'restore.action.restoreAfterReboot': 'Restaurer après redémarrage dans l’environnement de récupération…',
  'restore.action.hideMediaSteps': 'Masquer les étapes de démarrage depuis le support',
  'restore.action.bootFromMedia': 'Démarrer depuis le support de récupération à la place',

  'restore.title.restore': 'Restaurer une sauvegarde',
  'restore.title.clone': 'Cloner une sauvegarde',
  'restore.step.selectImage': 'Sélectionner l’image de sauvegarde',
  'restore.step.selectTargetDisk': 'Sélectionner le disque cible',
  'restore.step.selectTargetVirtualDisk': 'Sélectionner le disque virtuel cible',
  'restore.step.options': 'Options de restauration',
  'restore.summary.restoreTitle': 'Résumé de la restauration',
  'restore.summary.cloneTitle': 'Résumé du clonage',
  'restore.complete.restoreTitle': 'Restauration terminée',
  'restore.complete.cloneTitle': 'Clonage terminé',
  'restore.progress.restoreTitle': 'Restauration en cours',
  'restore.progress.cloneTitle': 'Clonage en cours',
  'restore.failure.title': 'Échec de la restauration',

  'restore.phase.readingImage': 'Lecture de l’image',
  'restore.phase.writingTarget': 'Écriture sur la cible',
  'restore.phase.completed': 'Terminé',
  'restore.phase.failed': 'Échec',
  'restore.phase.preparing': 'Préparation',

  'restore.error.preflightFailed': 'Échec de la vérification préalable',
  'restore.error.downloadFailed': 'Échec du téléchargement',
  'restore.error.stagingFailed': 'La préparation de la restauration a échoué.',
  'restore.error.restartFailed': 'La commande de redémarrage a échoué.',
  'restore.error.cancelStagedFailed': 'L’annulation de la restauration préparée a échoué.',
  'restore.error.notCompleted': 'La restauration ne s’est pas terminée.',
  'restore.error.planCannotRun': 'Ce plan ne peut pas s’exécuter — voir le message ci-dessus.',
  'restore.error.cannotRestore': 'Restauration impossible : {error}',

  'restore.blocked.waiting': 'En attente de la validation du plan…',
  'restore.blocked.chooseTarget': 'Choisissez d’abord une cible.',
  'restore.blocked.enterPassphrase': 'Saisissez la phrase secrète de l’image à l’étape précédente pour restaurer.',
  'restore.blocked.acknowledge': 'Cochez la confirmation ci-dessus pour continuer.',
  'restore.blocked.generic': 'Cette restauration ne peut pas encore démarrer.',

  'restore.filter.allSupported': 'Toutes les images de sauvegarde prises en charge',
  'restore.filter.backupImages': 'Images de sauvegarde',
  'restore.filter.macrium': 'Images Macrium Reflect',
  'restore.filter.allFiles': 'Tous les fichiers',
  'restore.filter.virtualDisks': 'Disques virtuels',

  'restore.image.label': 'Fichier image de sauvegarde :',
  'restore.image.selectPlaceholder': 'Sélectionnez un fichier image...',
  'restore.image.cloudLabel': 'Récupérer depuis le cloud (s3://, sftp://, ftp://)',
  'restore.image.fetching': 'Récupération…',
  'restore.image.fetch': 'Récupérer',
  'restore.image.downloading':
    'Téléchargement de {file} ({fileIndex}/{fileCount}) — {percent} % ({done} sur {total})',
  'restore.image.staged':
    '{stagedFrom} préparé — la copie temporaire est supprimée à la fin de la restauration.',
  'restore.image.infoTitle': 'Informations sur l’image',
  'restore.image.totalSize': 'Taille totale : {size}',
  'restore.image.partitions': 'Partitions : {count}',
  'restore.image.backupDate': 'Date de la sauvegarde : {date}',
  'restore.image.typeIncremental': 'Type : incrémentale {base}',
  'restore.image.baseSuffix': '(base : {name})',
  'restore.image.typeFull': 'Type : complète',
  'restore.image.encryption': 'Chiffrement : {value}',
  'restore.state.none': 'Aucun',
  'restore.state.aes': 'AES-256-GCM',

  'restore.target.physicalDisk': 'Disque physique',
  'restore.target.virtualDisk': 'Disque virtuel (VHD / VHDX)',
  'restore.target.warningVirtual':
    'Attention : la restauration écrit dans le fichier de disque virtuel et écrase son contenu !',
  'restore.target.warningDisk':
    'Attention : la restauration écrase les partitions sélectionnées du disque cible avec le contenu de l’image !',
  'restore.target.loading': 'Chargement des disques...',
  'restore.target.size': 'Taille : {size}',
  'restore.target.partitions': 'Partitions : {count}',
  'restore.target.vhdFileLabel': 'Fichier de disque virtuel (.vhd / .vhdx) :',
  'restore.target.sizeLabel': 'Taille (Go) :',
  'restore.target.typeLabel': 'Type :',
  'restore.target.dynamic': 'Dynamique (grandit à mesure que les données sont écrites)',
  'restore.target.fixed': 'Fixe (préalloue la taille complète)',
  'restore.target.vhdHint':
    'La taille n’est utilisée que lorsqu’il faut créer le fichier — la capacité d’un fichier existant est utilisée telle quelle. Un nouveau fichier reçoit une nouvelle table de partitions pour que les volumes restaurés apparaissent dans Windows.',
  'restore.target.partitionTitle': 'Sélectionner les partitions à restaurer',
  'restore.target.partitionInfo': 'Partition {index} - {size} ({fsType})',
  'restore.target.partitionSizeTitle':
    'Taille cible en Go. Laissez vide pour conserver la taille capturée ; une valeur inférieure réduit le système de fichiers NTFS.',
  'restore.target.unitGb': 'Go',
  'restore.target.minSize': '(min {size})',

  'restore.placement.warningStrong':
    'Cette image n’enregistre pas où commençait la partition sélectionnée sur le disque source.',
  'restore.placement.warningBody':
    ' La saisie d’un décalage de début cible est obligatoire pour cette restauration. Cette invite est normale pour ce type d’image et ne signifie pas que le disque cible est inadapté.',
  'restore.placement.offsetLabel': 'Décalage cible de la partition {index} (octets) :',
  'restore.placement.offsetAria': 'Décalage cible de la partition {index} en octets',
  'restore.placement.hint':
    'Utilisez le décalage qui correspond à la disposition du disque cible. « Utiliser 1 MiB » remplit 1048576 octets, un décalage courant pour la première partition ; ne le choisissez que si c’est la disposition souhaitée. Un décalage inconnu n’est jamais supposé être 0, et une nouvelle table GPT ne peut pas placer une partition à l’octet 0. Le modifier exige l’acquiescement à la disposition destructive à l’étape suivante.',

  'restore.preflight.passwordProtected': 'Cette image est protégée par mot de passe.',
  'restore.preflight.imagePassphrase': 'Phrase secrète de l’image',
  'restore.preflight.checkingPassphrase': 'Vérification de la phrase secrète…',
  'restore.preflight.passphraseHint':
    'Appuyez sur Entrée ou Vérifier pour utiliser cette phrase secrète. La clé est dérivée dans l’application ; seule la clé dérivée est transmise au helper élevé.',
  'restore.preflight.checkingTarget': 'Vérification du disque cible…',
  'restore.preflight.recoveryPassword': 'Mot de passe de récupération pour {letter} : (48 chiffres)',
  'restore.preflight.recoveryPasswordAria': 'Mot de passe de récupération BitLocker pour {letter}',
  'restore.preflight.unlocking': 'Déverrouillage…',
  'restore.preflight.unlock': 'Déverrouiller',
  'restore.preflight.unlockNotice': 'Volume {letter} : déverrouillé. Nouvelle vérification de la restauration…',
  'restore.preflight.unlockHint':
    'Le déverrouillage coûte une confirmation UAC sous Windows. Le mot de passe est transmis au helper élevé uniquement via son environnement — il n’est jamais écrit sur le disque.',
  'restore.preflight.required': 'Requis',
  'restore.preflight.targetCapacity': 'Capacité cible',
  'restore.preflight.target': 'Cible',
  'restore.preflight.virtualDiskFallback': 'Disque virtuel',
  'restore.preflight.diskFallback': 'Disque {index}',
  'restore.preflight.systemStrong': 'C’est le disque depuis lequel Windows s’exécute.',
  'restore.preflight.systemBody':
    ' Une restauration ne peut pas s’exécuter depuis une session Windows active vers ce disque — le volume système ne peut pas être déverrouillé en écriture, elle échouerait donc (et pourrait laisser le disque partiellement écrit).',
  'restore.preflight.chooseHow': 'Choisissez comment continuer :',
  'restore.preflight.mediaStep1Before': 'Créez une clé de récupération amorçable sous ',
  'restore.preflight.mediaStep1Strong': 'Support',
  'restore.preflight.mediaStep1After': '.',
  'restore.preflight.mediaStep2': 'Démarrez cette machine depuis cette clé.',
  'restore.preflight.mediaStep3':
    'Exécutez la restauration depuis l’assistant qu’elle lance — plus rien de Windows ne s’exécute alors, le disque peut donc être écrit.',
  'restore.preflight.stagingNote': 'Préparation de la restauration pour le redémarrage dans l’environnement de récupération…',
  'restore.preflight.stagedBody':
    'Préparée. Au prochain redémarrage, le PC démarre une fois dans l’environnement de récupération OPBS et la restauration s’y exécute automatiquement — vous pouvez l’annuler dans les 10 premières secondes de ce démarrage. Le résultat est rapporté au prochain lancement d’OPBS.',
  'restore.preflight.bitLockerSuspended':
    'La protection BitLocker est suspendue pendant un démarrage pour que la restauration puisse écrire le volume.',
  'restore.preflight.restarting': 'Redémarrage…',
  'restore.preflight.stagedCollapsed':
    'Une restauration est préparée — elle s’exécutera automatiquement au prochain redémarrage.',
  'restore.preflight.partitionCount': 'Le disque cible a déjà {count} partition(s).',
  'restore.preflight.overwriteExisting': ' La restauration écrase les données existantes sur place.',
  'restore.preflight.partialWrite':
    ' Cette restauration ne réécrit que les {count} partition(s) sélectionnée(s) à leurs décalages d’origine — la table de partitions et les partitions non sélectionnées restent intactes.',
  'restore.preflight.selectedWord': 'sélectionnée',
  'restore.preflight.writeTableScheme':
    'Cette restauration écrit une nouvelle table de partitions {scheme}, en effaçant la disposition actuelle du disque cible.',
  'restore.preflight.targetFileExists':
    'Un fichier de disque virtuel existe déjà à cet emplacement — la restauration écrase son contenu.',
  'restore.preflight.sameDisk':
    'Le disque cible correspond au disque depuis lequel l’image a été capturée. La restauration écrase la source.',
  'restore.preflight.encryptedPassphrase':
    'Cette image est chiffrée. Saisissez la phrase secrète pour la restaurer.',

  'restore.options.incremental': 'Inclure les deltas incrémentaux jusqu’à cette image',
  'restore.options.clearFreeSpace': 'Effacer l’espace libre après la restauration',
  'restore.options.clearHint':
    'Met à zéro chaque bloc absent de l’image pour que les fichiers créés après la sauvegarde ne puissent pas survivre (même avec des outils de récupération). Cela écrit tout l’espace libre de la cible et peut prendre des heures sur des disques lents — décochez pour une restauration bien plus rapide qui saute le nettoyage.',
  'restore.options.passphraseLabel': 'Phrase secrète de l’image :',
  'restore.options.passphraseChecked':
    'Vérifiée à l’étape précédente et utilisée pour cette restauration. Revenez en arrière pour la modifier.',
  'restore.options.passphraseMissing':
    'Aucune phrase secrète n’a encore été vérifiée. Revenez en arrière et saisissez-la avant de démarrer.',
  'restore.ack.full': 'Oui, je comprends que {detail}',
  'restore.ack.virtualDisk':
    'le fichier de disque virtuel sera écrasé et les données existantes seront perdues.',
  'restore.ack.writeTable':
    'le disque cible sera écrasé définitivement et les données existantes seront perdues.',
  'restore.ack.partitions':
    'les partitions sélectionnées seront écrasées par le contenu de l’image.',
  'restore.summary.sourceImage': 'Image source : {path}',
  'restore.summary.target': '{label} : {target} ({size})',
  'restore.summary.targetVirtualDisk': 'Disque virtuel cible',
  'restore.summary.targetDisk': 'Disque cible',
  'restore.summary.partitions': 'Partitions à restaurer : {count}',
  'restore.summary.requiredSpace': 'Espace requis : {size}',
  'restore.summary.clearFreeSpace': 'Effacer l’espace libre : {value}',
  'restore.summary.clearYes': 'Oui (plus lent, minutieux)',
  'restore.summary.clearNo': 'Non (rapide)',
  'restore.system.hintBefore':
    'Une restauration ne peut pas s’exécuter depuis Windows vers ce disque, le bouton propose donc la voie possible : la restauration est préparée et s’exécute dans l’environnement de récupération après un redémarrage. Vos options ci-dessus l’accompagnent. Pour utiliser le support de récupération à la place, allez',
  'restore.system.hintBackStrong': ' Retour',
  'restore.system.hintAfter': ' et choisissez « Démarrer depuis le support de récupération à la place ».',

  'restore.progress.phase': 'Phase : {phase}',
  'restore.progress.percent': 'Progression : {percent} %',
  'restore.progress.current': 'En cours : {partition}',
  'restore.progress.bytes': '{done} sur {total}',
  'restore.progress.speed': 'Vitesse : {speed}',
  'restore.progress.eta': 'Temps restant : {duration}',
  'restore.progress.lockedNote':
    'Le volume cible est verrouillé et temporairement masqué de l’Explorateur pendant l’écriture — il réapparaît à la fin de la restauration. C’est normal.',
  'restore.progress.cancel': 'Annuler la restauration',

  'restore.complete.cloneSuccess': 'Le disque a été cloné avec succès depuis l’image de sauvegarde.',
  'restore.complete.systemSuccess': 'Votre système a été restauré avec succès !',
  'restore.complete.restoreSuccess': 'Restauration terminée avec succès !',
  'restore.complete.restartRequired': 'Redémarrez l’ordinateur pour terminer le processus.',
  'restore.complete.noRestart':
    'Aucun redémarrage n’est nécessaire pour ce disque. Les volumes restaurés sont prêts — ouvrez-les dans l’Explorateur de fichiers ou la Gestion des disques.',
  'restore.complete.wrote': '{size}{targets}{duration} écrits.',
  'restore.complete.wroteTargets': ' sur {count} partition(s)',
  'restore.complete.wroteDuration': ' en {seconds}s',
  'restore.complete.cleared':
    '{count} blocs d’espace libre absents de l’image ont été effacés, les fichiers créés après la sauvegarde ont donc disparu.',
  'restore.complete.cacheHint':
    'Si un fichier apparaît encore dans l’Explorateur, éjectez le disque et rebranchez-le (ou redémarrez) pour que Windows vide son cache.',
  'restore.complete.warnings': 'Avertissements',
  'restore.complete.drillFailures': 'La simulation de restauration a signalé des échecs',

  // Dashboard
  'dashboard.title': 'Tableau de bord',
  'dashboard.stats.systemDisks': 'Disques système',
  'dashboard.stats.totalStorage': 'Stockage total',
  'dashboard.stats.usedStorage': 'Stockage utilisé',
  'dashboard.stats.backupCount': 'Nombre de sauvegardes',
  'dashboard.actions.partitionCopy': 'Copie de partition',
  'dashboard.actions.diskTools': 'Outils de disque',
  'dashboard.actions.note':
    'Faites glisser des partitions pour les copier, ou lancez des contrôles de santé du disque et une réparation du MBR.',

  'dashboard.winfsp.title': 'Runtime WinFsp non installé',
  'dashboard.winfsp.body': 'Nécessaire pour monter les partitions de sauvegarde comme lecteurs en lecture seule.',
  'dashboard.winfsp.installing': 'Installation… (confirmez l’invite UAC)',
  'dashboard.winfsp.installingShort': 'Installation…',
  'dashboard.winfsp.install': 'Installer WinFsp maintenant',
  'dashboard.helper.title': 'Automatisation des sauvegardes non activée',
  'dashboard.helper.body':
    'Enregistrez la tâche helper une fois pour que les sauvegardes s’exécutent sans invite UAC. Les sauvegardes planifiées à 2 h du matin échoueront sans cela.',
  'dashboard.helper.registering': 'Enregistrement…',
  'dashboard.helper.register': 'Enregistrer la tâche helper',

  'dashboard.analytics.title': 'Analyse des sauvegardes',
  'dashboard.analytics.diskCaptured': 'Disque capturé',
  'dashboard.analytics.imageStorage': 'Stockage des images',
  'dashboard.analytics.avgCompression': 'Compression moyenne',
  'dashboard.analytics.destinations': 'Destinations',

  'dashboard.table.destination': 'Destination',
  'dashboard.table.images': 'Images',
  'dashboard.table.chains': 'Chaînes',
  'dashboard.table.compression': 'Compression',
  'dashboard.table.bestChainEfficiency': 'Meilleure efficacité de chaîne',
  'dashboard.table.lastScrub': 'Dernière vérification',
  'dashboard.table.status': 'État',
  'dashboard.table.totalRepaired': 'Total réparé',
  'dashboard.table.corruptImages': 'Images corrompues',
  'dashboard.table.missingBases': 'Bases manquantes',
  'dashboard.table.chainStatus': 'État de la chaîne',
  'dashboard.table.tamperCheck': 'Contrôle d’altération',
  'dashboard.table.driftVsManifest': 'Écart par rapport au manifeste',
  'dashboard.table.reliability': 'Fiabilité',
  'dashboard.table.freeSpace': 'Espace libre',
  'dashboard.table.coverage': 'Couverture (vérifié / parité / vérification des données)',
  'dashboard.table.lastDrill': 'Dernière simulation',
  'dashboard.table.smart': 'SMART',
  'dashboard.table.writePerf': 'Perf. d’écriture',
  'dashboard.table.disk': 'Disque',
  'dashboard.table.model': 'Modèle',
  'dashboard.table.size': 'Taille',
  'dashboard.table.volumes': 'Volumes',
  'dashboard.table.health': 'Santé',
  'dashboard.table.details': 'Détails',
  'dashboard.table.history': 'Historique',
  'dashboard.table.latest': 'Le plus récent',
  'dashboard.table.signal': 'Signal',
  'dashboard.table.newestImage': 'Image la plus récente',
  'dashboard.table.prunePreview': 'Aperçu de l’élagage',
  'dashboard.table.name': 'Nom',
  'dashboard.table.date': 'Date',
  'dashboard.table.type': 'Type',

  'dashboard.status.ok': 'ok',
  'dashboard.status.needsAttention': 'à surveiller',
  'dashboard.status.never': 'jamais',
  'dashboard.status.neverScrubbed': 'jamais vérifiée',
  'dashboard.status.noManifest': 'pas de manifeste',
  'dashboard.status.clean': 'propre',
  'dashboard.status.drifted': 'modifiée',
  'dashboard.status.broken': 'cassée',
  'dashboard.status.tested': 'testée',
  'dashboard.status.neverTested': 'jamais testée',
  'dashboard.status.healthy': 'sain',
  'dashboard.status.atRisk': 'à risque',
  'dashboard.status.offline': 'hors ligne',
  'dashboard.status.failed': 'échec',
  'dashboard.status.notAvailable': 'n/d',
  'dashboard.status.noAnomalies': 'aucune anomalie',
  'dashboard.status.incremental': 'Incrémentale',
  'dashboard.status.full': 'Complète',
  'dashboard.status.verified': 'vérifiée',
  'dashboard.status.unverified': 'non vérifiée',
  'dashboard.status.drillTested': 'testée par simulation',

  'dashboard.scrub.title': 'Santé de la vérification des données',
  'dashboard.scrub.runNow': 'Lancer la vérification maintenant',
  'dashboard.scrub.starting': 'Démarrage…',
  'dashboard.integrity.title': 'Intégrité des sauvegardes',
  'dashboard.integrity.compactChains': 'Compacter les chaînes',
  'dashboard.integrity.compacting': 'Compactage {percent} %…',
  'dashboard.integrity.note':
    'Les chaînes avec des bases delta manquantes ou un écart de manifeste ne sont pas restaurables / pas fiables — examinez-les avant de compter sur une restauration.',
  'dashboard.integrity.deleted': '{count} supprimés, ',
  'dashboard.integrity.modified': '{count} modifiés, ',
  'dashboard.integrity.unexpected': '{count} inattendus',

  'dashboard.storage.title': 'Santé du stockage',
  'dashboard.storage.noteBefore':
    'Destinations à risque signalées pour examen — voir la CLI ',
  'dashboard.storage.noteAfter':
    ' pour les détails, ou lancez une vérification des données / une simulation sur la destination signalée.',
  'dashboard.storage.coverageTitle':
    '{verified} vérifiées, {parity} protégées par parité, {scrubbed} vérifiées en données',
  'dashboard.storage.perfTitle': '{write} MiB/s écriture, {read} MiB/s lecture',
  'dashboard.storage.perfTitleAt': '{write} MiB/s écriture, {read} MiB/s lecture ({at})',
  'dashboard.storage.smartUnavailable':
    'Données SMART indisponibles (le disque peut ne pas les prendre en charge ou nécessiter une élévation)',
  'dashboard.storage.free': '{free} libre(s)',
  'dashboard.storage.freeOf': '{free} libres sur {total}',
  'dashboard.storage.test': 'Tester',
  'dashboard.storage.running': 'En cours…',

  'dashboard.media.title': 'Santé du support',
  'dashboard.media.note':
    'Un disque de stockage signale des problèmes SMART. Les sauvegardes qui y écrivent sont refusées jusqu’à ce que le disque soit sain — remplacez ou faites réviser le support avant de compter dessus.',
  'dashboard.media.wear': '{percent} % d’usure',
  'dashboard.media.badSectors': '{count} secteurs défectueux',

  'dashboard.anomalies.title': 'Détection d’anomalies',
  'dashboard.anomalies.noteBefore':
    'Écarts détectés par rapport à l’historique d’exécution — voir la CLI ',
  'dashboard.anomalies.noteAfter':
    ' pour les détails complets de la référence, et vérifiez la source/les disques/la rétention avant de continuer.',
  'dashboard.anomalies.runs': '{count} exécution(s)',
  'dashboard.anomalies.cadence': 'cadence d’environ {days} j',
  'dashboard.anomalies.tooFewRuns': 'trop peu d’exécutions',
  'dashboard.anomalies.noCadence': 'pas de cadence',

  'dashboard.destinations.title': 'Destinations de sauvegarde',
  'dashboard.destinations.ago': 'il y a {days} j',
  'dashboard.destinations.wouldPrune': '{count} seraient élaguées',
  'dashboard.destinations.inRetention': 'dans la rétention',

  'dashboard.recent.title': 'Sauvegardes récentes',
  'dashboard.recent.scanFolder': 'Analyser le dossier de sauvegardes…',
  'dashboard.recent.selected': '{count} sélectionnée(s)',
  'dashboard.recent.open': 'Ouvrir',
  'dashboard.recent.restore': 'Restaurer',
  'dashboard.recent.clone': 'Cloner',
  'dashboard.recent.storeToCloud': 'Enregistrer dans le cloud',
  'dashboard.recent.storeToExternal': 'Enregistrer sur un disque externe',
  'dashboard.recent.loading': 'Chargement des sauvegardes…',
  'dashboard.recent.emptyBefore': 'Aucune sauvegarde trouvée pour l’instant. Créez votre première sauvegarde, ou',
  'dashboard.recent.emptyScanLink': 'analysez un dossier de sauvegardes',
  'dashboard.recent.emptyAfter': 'pour lister les images existantes.',
  'dashboard.recent.drillPassed': 'Simulation de restauration réussie {when}',

  'dashboard.message.scrubStarted':
    'Vérification des données lancée en arrière-plan pour {count} destination(s)',
  'dashboard.message.scrubFailed': 'Impossible de lancer la vérification',
  'dashboard.message.compactNone': 'Aucune chaîne delta à compacter',
  'dashboard.message.compactResult': '{compacted} chaîne(s) sur {total} compactée(s). ',
  'dashboard.message.compactSkipped': '{count} ignorée(s) ({error}). ',
  'dashboard.message.compactKept':
    'Les anciens membres de chaîne sont conservés — la rétention les élimine avec le temps.',
  'dashboard.message.compactFailed': 'Impossible de compacter les chaînes',
  'dashboard.message.perfDone':
    'Test d’écriture pour {directory} terminé : {write} MiB/s écriture, {read} MiB/s lecture.',
  'dashboard.message.perfFailed': 'Échec du test d’écriture pour {directory} : {error}',
  'dashboard.message.perfError': 'Impossible d’exécuter le test d’écriture pour {directory}',
  'dashboard.message.winfspFailed': 'L’installation de WinFsp a échoué.',
  'dashboard.message.uploading': 'Envoi vers le cloud…',
  'dashboard.message.uploaded': '{count} image(s) envoyée(s) vers le cloud.',
  'dashboard.message.uploadFailed': 'Échec de l’envoi de {count} image(s).',
  'dashboard.message.copying': 'Copie vers le disque externe…',
  'dashboard.message.copied': '{count} fichier(s) image copiés vers {dir}',
  'dashboard.error.unknown': 'erreur inconnue'
};
