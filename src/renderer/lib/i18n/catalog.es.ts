/**
 * Spanish translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const es: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Cargando…',
  'app.footer.advancedView': 'Vista avanzada',
  'app.footer.checkForUpdates': 'Buscar actualizaciones',
  'app.recovery.interrupted.title': 'Se interrumpió una restauración',
  'app.recovery.interrupted.targetDisk': 'disco {index}',
  'app.recovery.interrupted.targetFallback': 'su destino',
  'app.recovery.interrupted.body':
    'Se inició una restauración de {image} en {target} pero no terminó. Es posible que el destino esté parcialmente escrito y que Windows no arranque. Ahora no se ha cambiado nada: vuelva a ejecutar la restauración desde la página Restaurar cuando esté listo.',
  'app.recovery.interrupted.started': 'Iniciada {time}',
  'app.recovery.earlier.titlePrefix': 'Anterior: restauración desde el entorno de recuperación ',
  'app.recovery.earlier.finished': 'finalizada',
  'app.recovery.earlier.finishedOneWarning': 'finalizada con 1 advertencia',
  'app.recovery.earlier.finishedWarnings': 'finalizada con {count} advertencias',
  'app.recovery.earlier.failedTitle': 'Anterior: la restauración desde el entorno de recuperación falló',
  'app.recovery.history.when': 'Esta restauración se ejecutó {when} — antes de esta sesión. ',
  'app.recovery.history.generic':
    'Este es un informe de una restauración anterior, no de algo que acabe de ejecutar. ',
  'app.recovery.logNote': ' Registro completo: {path}.',
  'app.recovery.earlier.reportedMessages':
    'Estos son los mensajes que notificó el entorno de recuperación:',
  'app.recovery.earlier.completed': 'Se completó correctamente.',
  'app.recovery.earlier.didNotComplete': 'No se completó',
  'app.recovery.earlier.exitCode': ' (código de salida {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Vuelva a intentar la restauración o ejecútela desde el medio de recuperación.',

  // Navigation
  'nav.home': 'Inicio',
  'nav.dashboard': 'Panel',
  'nav.newBackup': 'Nueva copia',
  'nav.filesAndFolders': 'Archivos y carpetas',
  'nav.fileBackups': 'Copias de archivos',
  'nav.restore': 'Restaurar',
  'nav.migrate': 'Migrar',
  'nav.partitionCopy': 'Copiar partición',
  'nav.diskTools': 'Herramientas de disco',
  'nav.repositories': 'Repositorios',
  'nav.schedules': 'Programaciones',
  'nav.configBuilder': 'Asistente de configuración',
  'nav.browseFiles': 'Examinar archivos',
  'nav.recoveryMedia': 'Medio de recuperación',
  'nav.volumeShadowCopy': 'Copias de instantánea',
  'nav.network': 'Red',
  'nav.logs': 'Registros',
  'nav.settings': 'Configuración',
  'nav.running': 'En ejecución',

  // Home
  'home.title': 'Inicio',
  'home.intro': 'Empiece con una copia de seguridad, restaure archivos de una imagen o cree un medio de recuperación. Todo lo demás sigue disponible en la vista avanzada.',
  'home.dateUnavailable': 'fecha no disponible',
  'home.destinations.none': 'Aún no hay destinos de copia listados',
  'home.destinations.reachable': '{reachable} de {total} destino(s) accesible(s)',
  'home.card.backup.title': 'Crear copia ahora',
  'home.card.backup.body': 'Elija qué capturar y dónde guardar la imagen.',
  'home.card.files.title': 'Copia de seguridad de archivos y carpetas',
  'home.card.files.body': 'Mantenga versiones fechadas y cifradas de los archivos seleccionados en un repositorio.',
  'home.card.restore.title': 'Restaurar archivos',
  'home.card.restore.body': 'Elija una imagen y siga los pasos de restauración.',
  'home.card.browse.title': 'Examinar una imagen',
  'home.card.browse.body': 'Vea el interior de una imagen o móntela como unidad.',
  'home.card.media.title': 'Medio de recuperación',
  'home.card.media.body': 'Cree un medio para restaurar fuera de Windows.',
  'home.overview.title': 'Resumen de copias',
  'home.overview.checking': 'Comprobando la lista de copias…',
  'home.overview.unavailable': 'La lista de copias no está disponible ahora mismo. Aún puede iniciar una copia o una restauración.',
  'home.overview.latest': 'Última imagen listada',
  'home.overview.destinations': 'Destinos',
  'home.overview.destinationsHint': 'Según la comprobación actual de destinos.',
  'home.overview.none.before': 'Aún no hay copias listadas. Empiece con ',
  'home.overview.none.after': ' arriba.',
  'home.modeNote.before': '¿Necesita programaciones, herramientas de disco u otros controles? Use ',
  'home.modeNote.advanced': 'Vista avanzada',
  'home.modeNote.after': ' al final de la barra lateral.',

  // Logs
  'logs.title': 'Registros',
  'logs.refresh': 'Actualizar',
  'logs.back': 'Atrás',
  'logs.openFolder': 'Abrir carpeta',
  'logs.saveLog': 'Guardar registro',
  'logs.folder': 'Carpeta de registros:',
  'logs.saved': 'Registro guardado en {path}',
  'logs.error.save': 'No se pudo guardar el registro',
  'logs.error.folder': 'No se pudo abrir la carpeta de registros',
  'logs.error.list': 'No se pudieron listar los registros',
  'logs.error.read': 'No se pudo leer el registro',
  'logs.empty': 'Aún no hay archivos de registro',
  'logs.loading': 'Cargando…',
  'logs.selectFile': 'Seleccione un archivo de registro',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK no encontrado',
  'adkPrompt.body': 'OPBS usa el Windows ADK para crear medios de recuperación, y aún no está instalado en este equipo.',
  'adkPrompt.installing.body': 'Descargando e instalando el ADK (Herramientas de implementación + complemento WinPE). Confirme el aviso de UAC y espere: se descarga aproximadamente un gigabyte y puede tardar varios minutos.',
  'adkPrompt.error.install': 'La instalación del ADK falló.',
  'adkPrompt.install': 'Instalar ahora',
  'adkPrompt.dontShowAgain': 'No volver a mostrar',
  'adkPrompt.later': 'Más tarde',
  'adkPrompt.installing': 'Instalando…',
  'adkPrompt.retry': 'Reintentar',

  // Passphrase input
  'passphrase.aria': 'Frase de contraseña',
  'passphrase.hide': 'Ocultar frase de contraseña',
  'passphrase.show': 'Mostrar frase de contraseña',
  'passphrase.confirmPlaceholder': 'Vuelva a escribir para confirmar',
  'passphrase.confirmAria': 'Confirmar frase de contraseña',
  'passphrase.status.incomplete': 'Vuelva a escribir la frase de contraseña para confirmar.',
  'passphrase.status.match': 'Las frases de contraseña coinciden.',
  'passphrase.status.mismatch': 'Las frases de contraseña no coinciden.',

  // Splash screen
  'splash.status': 'Cargando unidades y datos de copias…',

  // Toast host
  'toast.checking.title': 'Buscando actualizaciones…',
  'toast.checking.body': 'Contactando con las versiones de GitHub.',
  'toast.available.title': 'Actualización v{version} disponible',
  'toast.available.body': 'Descargando en segundo plano: puede seguir trabajando.',
  'toast.upToDate.title': 'Está al día',
  'toast.upToDate.body': 'OPBS v{version} es la última versión.',
  'toast.downloaded.title': 'Actualización lista para instalar',
  'toast.downloaded.body': 'Se ha descargado OPBS v{version}. Reinicie para aplicarla o haga clic aquí para instalarla ahora.',
  'toast.error.title': 'La comprobación de actualizaciones falló',
  'toast.error.body': 'Error desconocido',

  // Settings
  'settings.title': 'Configuración',
  'settings.appearance': 'Apariencia',
  'settings.theme.system': 'Igual que Windows',
  'settings.theme.light': 'Claro',
  'settings.theme.dark': 'Oscuro',
  'settings.interfaceView': 'Vista de la interfaz',
  'settings.interfaceView.help':
    'Avanzada es la vista completa actual. Estándar muestra una página de inicio y una barra lateral más cortas. Elija una vista y luego use Guardar configuración para aplicarla.',
  'settings.interfaceView.advanced': 'Avanzada',
  'settings.interfaceView.standard': 'Estándar',
  'settings.language': 'Idioma',
  'settings.language.system': 'Predeterminado del sistema',
  'settings.language.english': 'Inglés',
  'settings.language.german': 'Alemán',
  'settings.language.spanish': 'Español',
  'settings.language.help':
    'Los idiomas adicionales aparecen aquí cuando hay traducciones disponibles. Lo que no esté traducido se muestra en inglés.',

  'settings.common.browse': 'Examinar',
  'settings.common.when': 'Cuándo ejecutar:',
  'settings.common.backupDirectory': 'Carpeta de copias:',
  'settings.common.selectFolder': 'Seleccionar una carpeta...',
  'settings.common.testing': 'Probando…',
  'settings.common.testConnection': 'Probar conexión',
  'settings.common.connectionFailed': 'Conexión fallida: {error}',
  'settings.common.connectionFailedBare': 'Conexión fallida',
  'settings.common.host': 'Servidor:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Puerto:',
  'settings.common.username': 'Nombre de usuario:',
  'settings.common.password': 'Contraseña:',
  'settings.common.remotePath': 'Ruta remota predeterminada:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Imagen más reciente',
  'settings.common.allImages': 'Todas las imágenes',
  'settings.common.unknown': 'desconocido',
  'settings.common.notifyDrillFailure': 'Notificar cuando falle una prueba',
  'settings.common.imagePassphrase':
    'Frase de contraseña de la imagen (déjela vacía si las imágenes no están cifradas):',

  'settings.backupDefaults.title': 'Valores predeterminados de copia',
  'settings.backupDefaults.compression': 'Nivel de compresión predeterminado:',
  'settings.backupDefaults.compression.none': 'Ninguna',
  'settings.backupDefaults.compression.fast': 'Rápida',
  'settings.backupDefaults.compression.balanced': 'Equilibrada',
  'settings.backupDefaults.compression.best': 'Mejor',
  'settings.backupDefaults.compression.maximum': 'Máxima',
  'settings.backupDefaults.jobPriority': 'Prioridad de trabajos de disco:',
  'settings.backupDefaults.jobPriority.normal': 'Normal: prioridad predeterminada',
  'settings.backupDefaults.jobPriority.belowNormal':
    'Por debajo de lo normal: mantiene el equipo ágil',
  'settings.backupDefaults.jobPriority.idle': 'Inactiva: usar solo tiempo de CPU libre',
  'settings.backupDefaults.jobPriority.help':
    'Reduce la prioridad de CPU de los trabajos de copia, restauración, clonación y prueba de discos mientras se ejecutan. Pueden tardar más si otras aplicaciones están ocupadas; no cambia los datos escritos o guardados.',
  'settings.backupDefaults.verify': 'Activar la verificación de forma predeterminada',
  'settings.backupDefaults.location': 'Ubicación de copia predeterminada:',

  'settings.logging.title': 'Registro',
  'settings.logging.level': 'Nivel de registro:',
  'settings.logging.debug': 'Depuración',
  'settings.logging.info': 'Información',
  'settings.logging.warn': 'Advertencia',
  'settings.logging.error': 'Error',

  'settings.retention.title': 'Retención',
  'settings.retention.autoCleanup': 'Activar la limpieza automática de copias antiguas',
  'settings.retention.keepDays': 'Conservar copias durante (días):',
  'settings.retention.keepFull': 'Cadenas completas a conservar:',
  'settings.retention.keepDeltas': 'Deltas finales por cadena:',

  'settings.compaction.title': 'Compactación de cadenas',
  'settings.compaction.afterBackup':
    'Compactar automáticamente tras la copia (deltas, 0 = desactivado):',
  'settings.compaction.help':
    'Cuando una copia programada deja una cadena con al menos esta cantidad de deltas, se aplana en una sola imagen verificada antes de aplicar la retención. Los miembros antiguos de la cadena se eliminan cuando la nueva imagen está en su lugar. 0 desactiva la compactación automática.',

  'settings.elevation.title': 'Elevación para copias',
  'settings.elevation.help':
    'Las copias necesitan acceso sin procesar al disco y VSS, lo que requiere elevación. Registre la tarea Helper de OPBS una vez: después, las copias y las copias programadas se ejecutan con privilegios sin un aviso de UAC.',
  'settings.elevation.registered':
    'La tarea Helper de OPBS está registrada. Las copias se ejecutan sin avisos de UAC.',
  'settings.elevation.notRegistered':
    'No registrada: cada copia provoca un aviso de UAC. Las copias programadas a las 2 de la madrugada fallarán si no hay nadie en el equipo.',
  'settings.elevation.registering': 'Registrando...',
  'settings.elevation.register': 'Registrar la tarea Helper (UAC una sola vez)',
  'settings.elevation.registrationFailed': 'El registro falló',

  'settings.verification.title': 'Verificación programada',
  'settings.verification.help':
    'Verifica imágenes según una programación mientras la aplicación está abierta (no necesita elevación). Para verificaciones o copias sin interfaz siempre activas, registre una tarea en el Programador de tareas de Windows desde la CLI.',
  'settings.verification.enable': 'Activar la verificación programada',
  'settings.verification.images': 'Imágenes a comprobar:',
  'settings.verification.notifyFailure': 'Notificar si falla la verificación',

  'settings.drill.title': 'Pruebas de restauración programadas',
  'settings.drill.helpBefore':
    'Restaura periódicamente la copia sin cifrar más reciente de una carpeta en un disco de pruebas, la lee de vuelta del disco y valida los sistemas de archivos. Esto demuestra de extremo a extremo que «las restauraciones funcionan»: la restauración es la parte que uno descubre en el peor momento. ',
  'settings.drill.helpStrong': 'Destructivo:',
  'settings.drill.helpAfter':
    ' el disco de destino se sobrescribe, así que dedique un disco de pruebas que pueda permitirse perder.',
  'settings.drill.enable': 'Activar las pruebas de restauración programadas',
  'settings.drill.directoryPlaceholder':
    'Seleccione la carpeta con la imagen a probar...',
  'settings.drill.passphrasePlaceholder':
    'Permite probar imágenes cifradas',
  'settings.drill.passphraseAria': 'Frase de contraseña de la imagen para las pruebas programadas',
  'settings.drill.target': 'Disco de destino (de pruebas): se sobrescribirá:',
  'settings.drill.diskOption': 'Disco {index} — {model} ({size})',
  'settings.drill.verifyBeforeWrite': 'Verificar la cadena antes de escribir',

  'settings.migrateDrill.title': 'Pruebas de migración programadas',
  'settings.migrateDrill.helpBefore':
    'Crea periódicamente un plan de migración de simulación (',
  'settings.migrateDrill.helpMid':
    ' — lo mismo que ejecuta el asistente de migración) con la imagen de copia más reciente de una carpeta, para el perfil que indique abajo. ',
  'settings.migrateDrill.helpStrong': 'Solo lectura:',
  'settings.migrateDrill.helpAfter':
    ' nunca se escribe nada: la prueba solo demuestra que la imagen aún produce un plan completo y sin rechazos mientras sigue siendo una copia desde la que podría migrar.',
  'settings.migrateDrill.enable': 'Activar las pruebas de migración programadas',
  'settings.migrateDrill.profile': 'Perfil para el plan:',
  'settings.migrateDrill.profilePlaceholder':
    'p. ej. rober (un usuario en Users/ dentro de la imagen)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Permite probar imágenes cifradas',
  'settings.migrateDrill.passphraseAria':
    'Frase de contraseña de la imagen para las pruebas de migración',
  'settings.migrateDrill.lastPassed': 'Última prueba: SUPERADA — {at}',
  'settings.migrateDrill.lastFailed': 'Última prueba: FALLIDA — {at}',
  'settings.migrateDrill.none': 'Aún no hay pruebas de migración registradas.',
  'settings.migrateDrill.plannedFiles': ' — {count} archivo(s) planificados',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Verificación de datos programada',
  'settings.scrub.helpBefore':
    'Autocuración contra la degradación de bits: relee cada bloque de cada imagen según una programación y reconstruye los bloques dañados a partir del archivo de paridad XOR (',
  'settings.scrub.helpAfter':
    ') que se escribe automáticamente tras cada copia. Un bloque se repara (no solo se informa) siempre que exista paridad.',
  'settings.scrub.enable': 'Activar la verificación de datos programada',
  'settings.scrub.folderPlaceholder':
    'Seleccione la carpeta con imágenes a verificar...',
  'settings.scrub.scope': 'Alcance:',
  'settings.scrub.scopeAll': 'Todas las imágenes',
  'settings.scrub.scopeNewest': 'Solo la imagen más reciente',
  'settings.scrub.repair':
    'Reparar los bloques dañados con la paridad cuando esté disponible',
  'settings.scrub.notifyFailure':
    'Notificar cuando la verificación siga informando fallos',

  'settings.imageProtection.title': 'Protección de imágenes',
  'settings.imageProtection.helpBefore':
    'Supervisión opcional de un repositorio OPBS (no una carpeta de copias normal). Un centinela rápido y de solo lectura comprueba el diario firmado y los metadatos de archivos al iniciar y a intervalos; una verificación completa programada ',
  'settings.imageProtection.helpAfter':
    ' lee las imágenes y calcula sus hashes. Aquí no se repara, desbloquea, depura ni elimina nada.',
  'settings.imageProtection.enable': 'Activar la protección de imágenes',
  'settings.imageProtection.repoDir': 'Carpeta del repositorio:',
  'settings.imageProtection.repoPlaceholder':
    'Seleccione el repositorio OPBS a supervisar...',
  'settings.imageProtection.interval':
    'Intervalo de comprobación rápida (minutos, 5–1440):',
  'settings.imageProtection.cron': 'Cron de verificación completa:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (diario a las 03:00)',
  'settings.imageProtection.passphrase':
    'Frase de contraseña del repositorio (solo para repositorios con frase de contraseña):',
  'settings.imageProtection.passphraseAria':
    'Frase de contraseña del repositorio de protección de imágenes',
  'settings.imageProtection.notifyFailure':
    'Notificarme si falla una comprobación (usa la configuración de notificaciones)',
  'settings.imageProtection.checking': 'Comprobando…',
  'settings.imageProtection.checkNow': 'Comprobar ahora (rápido)',
  'settings.imageProtection.checkOk':
    'Última comprobación correcta: {files} archivo(s) comprobados, secuencia del diario {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Última comprobación correcta: {files} archivo(s) comprobados, secuencia del diario {seq} (línea base actualizada).',
  'settings.imageProtection.checkFailed':
    'Última comprobación FALLIDA: {count} problema(s).',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Nube (S3)',
  'settings.s3.helpBefore': 'Credenciales para copiar en destinos ',
  'settings.s3.helpMid':
    '. La URI de destino del asistente de copia sigue determinando qué bucket y prefijo se escriben; el perfil de aquí proporciona las claves de acceso, la región y el endpoint. Cualquier variable de entorno ',
  'settings.s3.helpAfter': ' tiene prioridad cuando está definida.',
  'settings.s3.region': 'Región:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Endpoint (opcional, personalizado/compatible con S3):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Bucket predeterminado:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Prefijo predeterminado:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'ID de clave de acceso:',
  'settings.s3.accessKeyAria': 'ID de clave de acceso de S3',
  'settings.s3.secretKey': 'Clave de acceso secreta:',
  'settings.s3.secretKeyAria': 'Clave de acceso secreta de S3',
  'settings.s3.forcePathStyle':
    'Forzar solicitudes de estilo de ruta (MinIO y la mayoría de endpoints compatibles con S3)',
  'settings.s3.objectLock': 'Modo Object Lock (WORM):',
  'settings.s3.objectLockOff': 'Desactivado',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (los administradores pueden omitirlo)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (no se puede acortar)',
  'settings.s3.retention': 'Retención del bloqueo (días):',
  'settings.s3.hintBefore': 'Cuando se define, cada objeto subido a un destino ',
  'settings.s3.hintMid':
    ' (imágenes, archivos adjuntos, subidas manuales de cadenas) lleva cabeceras de retención de S3 Object Lock y pasa a ser indeleble e inmodificable en S3 durante el periodo de retención: ',
  'settings.s3.hintStrong': 'WORM real',
  'settings.s3.hintAfter':
    ', incluso frente a un administrador local. El bucket debe tener Object Lock activado (con o sin retención predeterminada); de lo contrario la subida falla con un error de S3.',
  'settings.cloud.connectedKeys':
    'Conectado: {count} clave(s) listadas en la ubicación predeterminada.',
  'settings.cloud.connectedFiles':
    'Conectado: {count} archivo(s) listados en la ubicación predeterminada.',

  'settings.sftp.title': 'Nube (SFTP)',
  'settings.sftp.helpBefore': 'Credenciales para copiar en destinos ',
  'settings.sftp.helpMid':
    '. La URI de destino del asistente de copia sigue determinando el host y la carpeta; el perfil de aquí proporciona credenciales y una ruta alternativa. Cualquier variable de entorno ',
  'settings.sftp.helpAfter':
    ' tiene prioridad cuando está definida. La clave privada puede ser una ruta a un archivo PEM.',
  'settings.sftp.privateKey': 'Clave privada (ruta del archivo PEM):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Contraseña de SFTP',

  'settings.ftp.title': 'Nube (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Credenciales para copiar en destinos ',
  'settings.ftp.helpMid1':
    '. La URI de destino del asistente de copia sigue determinando el host y la carpeta; el perfil de aquí proporciona credenciales, una ruta alternativa y el modo TLS. ',
  'settings.ftp.helpMid2':
    ' tiene prioridad sobre las variables de entorno cuando está definida. El FTP simple envía credenciales y nombres de archivo en texto claro: prefiera ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    ') salvo que el servidor solo admita protocolos antiguos. Las imágenes siguen cifradas con AES-256-GCM en cualquier caso.',
  'settings.ftp.security': 'Seguridad de la conexión:',
  'settings.ftp.helpStrong': 'TLS explícito',
  'settings.ftp.secureExplicit': 'TLS explícito (ftps://, recomendado)',
  'settings.ftp.secureImplicit': 'TLS implícito (puerto 990)',
  'settings.ftp.securePlain': 'FTP simple (sin cifrar)',
  'settings.ftp.passwordAria': 'Contraseña de FTP',

  'settings.notifications.title': 'Notificaciones',
  'settings.notifications.enable': 'Activar notificaciones',
  'settings.notifications.failure': 'Notificar en caso de fallo',
  'settings.notifications.success': 'Notificar en caso de éxito',
  'settings.notifications.webhook': 'URL del webhook (opcional):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Enviar notificaciones por correo electrónico',
  'settings.notifications.email.help':
    'El correo usa las mismas opciones de éxito/fallo que las notificaciones de escritorio y el webhook.',
  'settings.notifications.email.host': 'Servidor SMTP:',
  'settings.notifications.email.port': 'Puerto SMTP:',
  'settings.notifications.email.secure': 'Usar TLS implícito (normalmente puerto 465)',
  'settings.notifications.email.secureHint':
    'Déjelo desactivado para STARTTLS (normalmente puerto 587). Actívelo si su proveedor exige una conexión TLS desde el principio.',
  'settings.notifications.email.username': 'Usuario SMTP (opcional):',
  'settings.notifications.email.password': 'Contraseña SMTP:',
  'settings.notifications.email.from': 'Dirección del remitente:',
  'settings.notifications.email.to': 'Dirección del destinatario:',
  'settings.notifications.email.test': 'Enviar correo de prueba',
  'settings.notifications.email.testOk': 'Correo de prueba enviado. Revise la bandeja de entrada.',

  'settings.errorReporting.title': 'Informes de errores',
  'settings.errorReporting.help':
    'Participe voluntariamente enviando informes anónimos de fallos y errores. Se eliminan las rutas de archivo locales de los seguimientos de pila antes de que algo salga de este equipo.',
  'settings.errorReporting.enable': 'Enviar informes de errores anónimos',
  'settings.errorReporting.endpoint': 'URL del endpoint de informes de errores:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Los informes se agrupan y se envían como JSON. Déjelo vacío para registrar los errores solo localmente.',

  'settings.fileAssociations.title': 'Asociaciones de archivos',
  'settings.fileAssociations.help':
    'Registra OPBS como controlador de Windows para las imágenes .opbs. Esto habilita el menú contextual (examinar, montar, restaurar, verificar) y la apertura con doble clic. Los cambios se aplican de inmediato y se mantienen entre actualizaciones.',
  'settings.fileAssociations.enable': 'Asociar imágenes .opbs con OPBS',

  'settings.startup.title': 'Inicio',
  'settings.startup.adkPrompt': 'Mostrar el aviso de Windows ADK al iniciar',
  'settings.startup.adkHelp':
    'El aviso de Windows ADK ofrece instalar el ADK necesario para crear medios de recuperación. Si solo hace copias, examina y restaura imágenes, puede desactivar el aviso aquí.',
  'settings.startup.checkUpdates': 'Buscar actualizaciones al iniciar',
  'settings.startup.checkUpdatesHelp':
    'Cuando está activado, OPBS busca silenciosamente nuevas versiones al iniciar y descarga una en segundo plano para instalarla al salir. Cuando está desactivado, OPBS nunca contacta con GitHub por su cuenta: sin comprobación al iniciar y sin aviso de error si un cortafuegos lo bloquea. El botón «Buscar actualizaciones» siempre funciona. Se aplica en el próximo inicio.',

  'settings.settingsBackup.title': 'Copia de la configuración',
  'settings.settingsBackup.help':
    'Exporte su configuración y sus copias programadas a un archivo JSON, o restáurelas desde una exportación anterior.',
  'settings.settingsBackup.export': 'Exportar configuración',
  'settings.settingsBackup.import': 'Importar configuración',
  'settings.settingsBackup.exported': 'Exportado a {path}',
  'settings.settingsBackup.exportFailed': 'La exportación falló',
  'settings.settingsBackup.imported': 'Configuración importada.',
  'settings.settingsBackup.importFailed': 'La importación falló',

  'settings.save': 'Guardar configuración',

  // Backup
  'backup.action.cancel': 'Cancelar',
  'backup.action.next': 'Siguiente',
  'backup.action.back': 'Atrás',
  'backup.action.delete': 'Eliminar',
  'backup.action.retry': 'Reintentar',
  'backup.action.clear': 'Limpiar',
  'backup.action.done': 'Listo',
  'backup.action.use': 'Usar',
  'backup.action.browse': 'Examinar',
  'backup.action.startBackup': 'Iniciar copia',

  'backup.title': 'Crear nueva copia de seguridad',
  'backup.step.source': 'Seleccionar disco de origen',
  'backup.step.destination': 'Seleccionar destino',
  'backup.step.options': 'Opciones de copia',
  'backup.summary.title': 'Resumen de la copia',

  'backup.phase.snapshotting': 'Creando instantánea',
  'backup.phase.backingUp': 'Copiando',
  'backup.phase.verifying': 'Verificando la imagen',
  'backup.phase.finalizing': 'Finalizando',
  'backup.phase.completed': 'Completado',
  'backup.phase.error': 'Error',
  'backup.phase.preparing': 'Preparando...',

  'backup.bitlocker.label': 'BitLocker:',
  'backup.bitlocker.checking': 'Comprobando estado…',
  'backup.bitlocker.none': 'No se encontraron volúmenes BitLocker.',
  'backup.bitlocker.checkedWithNotesOne': '1 volumen comprobado: vea las notas abajo.',
  'backup.bitlocker.checkedWithNotesMany': '{count} volúmenes comprobados: vea las notas abajo.',
  'backup.bitlocker.checkedOkOne': '1 volumen comprobado: no se encontraron problemas.',
  'backup.bitlocker.checkedOkMany': '{count} volúmenes comprobados: no se encontraron problemas.',
  'backup.bitlocker.needsElevation': 'Se necesitan derechos de administrador para leer el estado.',
  'backup.bitlocker.checkElevated': 'Comprobar (un aviso de UAC)',
  'backup.bitlocker.notChecked': 'Sin comprobar',
  'backup.bitlocker.statusFailed': 'La comprobación del estado de BitLocker falló.',
  'backup.bitlocker.locked':
    '{letter}: está bloqueado por BitLocker: desbloquéelo (Herramientas de disco) antes de crear la imagen.',
  'backup.bitlocker.encrypted':
    '{letter}: está cifrado ({conversion}): active el cifrado de la copia (frase de contraseña) en el paso de opciones para que las claves de recuperación se guarden con la copia.',
  'backup.bitlocker.noRecoveryProtector':
    '{letter}: no tiene un protector de contraseña de recuperación, por lo que OPBS no puede guardar una clave de recuperación para él.',
  'backup.bitlocker.unlockedNotEncrypted':
    '{letter}: desbloqueado y sin cifrar: no se requiere acción.',
  'backup.bitlocker.unlocked': '{letter}: desbloqueado: no se requiere acción.',

  'backup.source.loading': 'Cargando discos...',
  'backup.source.allDisks':
    'Copiar todo el sistema (todos los discos, todas las particiones) en un destino',
  'backup.source.allDisksHint':
    'Copia central: cada disco con particiones ({count} disponibles) se copia secuencialmente al destino que elija a continuación.',
  'backup.source.virtualDisk': 'Disco virtual:',
  'backup.source.change': 'Cambiar…',
  'backup.source.useDiskInstead': 'Usar un disco en su lugar',
  'backup.source.pickVhd': 'Copiar desde un archivo VHD/VHDX…',
  'backup.source.vhdHint':
    'Se capturan todas las particiones del disco virtual: el diseño del archivo se lee al iniciar la copia (se conecta protegido contra escritura y luego se desconecta).',
  'backup.source.vhdDialogTitle': 'Seleccionar un disco virtual para copiar',
  'backup.source.vhdFilterVirtual': 'Discos virtuales',
  'backup.source.vhdFilterAll': 'Todos los archivos',
  'backup.source.loadProfile': 'Cargar perfil:',
  'backup.source.chooseProfile': 'Elegir una configuración guardada…',
  'backup.source.imageEntireDisk': 'Crear imagen de todo este disco',
  'backup.source.size': 'Tamaño: {size}',
  'backup.source.partitions': 'Particiones: {count}',
  'backup.source.partitionSelect': 'Seleccionar particiones a copiar',
  'backup.source.partitionFallback': 'Partición {index}',

  'backup.profile.missingDisk':
    'El perfil «{name}» hace referencia al disco {index}, que no está presente en este equipo.',
  'backup.profile.applied': 'Perfil «{name}» aplicado.',
  'backup.profile.saved': 'Perfil «{name}» guardado.',
  'backup.profile.enterName': 'Introduzca un nombre de perfil.',
  'backup.profile.physicalOnly':
    'Los perfiles guardan orígenes de disco físicos: seleccione un disco en lugar de un archivo VHD/VHDX.',
  'backup.profile.singleDisk':
    'Los perfiles guardados copian un solo disco (es lo que ejecuta el programador). Deseleccione hasta dejar un disco para guardar un perfil, o ejecute la copia de varios discos directamente.',
  'backup.profile.selectSourceAndDest': 'Seleccione primero un disco de origen y un destino.',
  'backup.profile.selectPartition': 'Seleccione al menos una partición para copiar.',
  'backup.profile.passphraseMismatch':
    'Las frases de contraseña no coinciden: vuelva a escribirlas para confirmar.',
  'backup.profile.saveFailed': 'No se pudo guardar el perfil.',
  'backup.profile.namePlaceholder': 'Nombre del perfil, p. ej. Estación semanal',
  'backup.profile.saveButton': 'Guardar como perfil',
  'backup.profile.saveLabel': 'Guardar como perfil:',
  'backup.profile.reuseHint': 'Reutilice esta configuración más tarde desde el primer paso.',

  'backup.destination.label': 'Destino:',
  'backup.destination.placeholder':
    'Carpeta local, s3://bucket/prefix o sftp://user@host/path',
  'backup.destination.hideNetwork': 'Ocultar recursos de red',
  'backup.destination.browseNetwork': 'Examinar la red…',
  'backup.destination.protocolNoteBefore': 'Use ',
  'backup.destination.protocolNoteMid': ' o ',
  'backup.destination.protocolNoteAfter':
    ' para subir la imagen terminada con las credenciales de la nube configuradas en Configuración.',
  'backup.destination.imageName': 'Nombre de la imagen:',
  'backup.destination.imageNamePlaceholder': 'Déjelo vacío para opbs-diskN-<fecha>.opbs',
  'backup.destination.imageNoteBefore': 'Nombre base del archivo de imagen. ',
  'backup.destination.imageNoteAfterExt':
    ' se añade automáticamente; las imágenes de varios volúmenes añaden ',
  'backup.destination.imageNoteComma': ', ',
  'backup.destination.imageNoteAfterSuffixes': ', … sufijos.',
  'backup.destination.repoLabel': 'Repositorio inmutable:',
  'backup.destination.repoSelectTitle': 'Seleccionar un repositorio OPBS',
  'backup.destination.repoInvalid':
    'No es un repositorio OPBS: inicialice uno primero en la vista Repositorios.',
  'backup.destination.s3Invalid': 'Introduzca una ubicación s3://bucket/prefix.',
  'backup.destination.useRepo': 'Usar un repositorio…',
  'backup.destination.openS3': 'Abrir repositorio S3',
  'backup.destination.lockDays': 'Bloqueo (días):',
  'backup.destination.s3NoteBefore': 'La imagen se sube a ',
  'backup.destination.s3NoteAfter':
    ' en S3 y se registra como inmutable durante {days} día(s). Sígala en la vista Repositorios.',
  'backup.destination.localNoteBefore': 'La imagen va a ',
  'backup.destination.localNoteAfter':
    ', se protege contra escritura y se registra como inmutable durante {days} día(s). Sígala en la vista Repositorios.',
  'backup.destination.noRepoNoteBefore':
    'Guarde sus copias en un repositorio firmado y de solo anexado: las imágenes se protegen contra escritura y se bloquean por tiempo, y ',
  'backup.destination.noRepoNoteAfter': ' detecta ediciones o eliminaciones.',

  'backup.options.compressionLevel': 'Nivel de compresión:',
  'backup.options.compression0': 'Ninguna: la más rápida, sin compresión',
  'backup.options.compression1': 'Rápida: ~200 MB/s, compresión ligera',
  'backup.options.compression3': 'Equilibrada: ~100 MB/s, buena relación (predeterminada)',
  'backup.options.compression6': 'Mejor: ~40 MB/s, compresión alta',
  'backup.options.compression9': 'Máxima: ~15 MB/s, tamaño mínimo',
  'backup.options.compressionHint':
    'Los niveles más altos producen imágenes más pequeñas pero tardan más. Con zstd nativo, «Equilibrada» suele mantener 100+ MB/s en hardware moderno.',
  'backup.options.compressionMethod': 'Método de compresión:',
  'backup.options.methodZstd': 'Zstandard (zstd)',
  'backup.options.methodDeflate': 'Deflate (zlib)',
  'backup.options.methodHint':
    'Zstandard comprime más rápido y normalmente más; deflate es el respaldo clásico.',
  'backup.options.compressionThreads': 'Hilos de compresión:',
  'backup.options.threadsHint':
    '1+ paraleliza la compresión entre hilos de trabajo (0 lo desactiva).',
  'backup.options.advanced': 'Opciones avanzadas',
  'backup.options.readLanes': 'Canales de lectura solapados (experimental):',
  'backup.options.lane1': '1: una lectura a la vez (predeterminado)',
  'backup.options.lane2': '2: dos lecturas en curso',
  'backup.options.lane4': '4: cuatro lecturas en curso',
  'backup.options.lane8': '8: ocho lecturas en curso',
  'backup.options.lanesHint':
    'Mantiene varias lecturas de origen en curso mientras las tramas se escriben en orden. Es opcional: aún no se ha medido fuera del proyecto, y el grupo de hilos de E/S de Node solo puede atender cuatro lecturas a la vez, así que los valores superiores a 4 se encolan en su mayoría.',
  'backup.options.vssConsistency': 'Consistencia de la instantánea VSS:',
  'backup.options.vssApplication':
    'Consistente con la aplicación (predeterminado, coordina con los escritores)',
  'backup.options.vssCrash': 'Consistente ante fallos (más rápido, omite la coordinación de escritores)',
  'backup.options.vssHint':
    'Las instantáneas consistentes ante fallos omiten los metadatos y la coordinación de los escritores VSS y pueden ser más rápidas, pero no son consistentes con la aplicación para las aplicaciones compatibles con VSS (por ejemplo, bases de datos). Úselo como opción avanzada cuando la coordinación de escritores sea lenta o innecesaria.',
  'backup.options.verify': 'Verificar la copia al terminar',
  'backup.options.usedData': 'Copiar solo los datos usados (omitir espacio libre)',
  'backup.options.usedDataHint':
    'Lee el mapa de asignación del sistema de archivos (NTFS, FAT32, exFAT) para omitir por completo el espacio libre: una unidad de 256 GB mayormente vacía se copia como unos pocos GB en lugar del disco entero.',
  'backup.options.liveFallback':
    'Copiar sin instantánea cuando Windows no pueda congelar un volumen',
  'backup.options.liveFallbackHint':
    'Normalmente OPBS se detiene cuando Windows no puede crear una copia de instantánea, porque la imagen no tendría un único punto en el tiempo y podría restaurarse como un sistema de archivos que parece dañado aunque cada bloque se verifique. Active esto solo para un lápiz USB o un volumen que un VSS sano se niegue a instantanear (por ejemplo, un dispositivo flash que devuelve 0x8004230c). Los volúmenes afectados se capturan en vivo, con una advertencia que los nombra; el resto se congela con normalidad.',
  'backup.options.usn': 'Diario USN (leer solo los bloques cambiados en las incrementales)',
  'backup.options.usnHint':
    'Pregunta a NTFS qué archivos cambiaron desde la última copia y lee solo sus bloques. Si el diario no está disponible o no es fiable, la copia lee todo en silencio, así que siempre es seguro: solo más rápido cuando funciona.',
  'backup.options.usnThreshold': 'Umbral de exploración completa de USN (%):',
  'backup.options.noLimit': 'Sin límite',
  'backup.options.usnThresholdHint':
    'Cuando el diario marca como cambiados más de esta proporción de una partición, se leen todos los bloques (0-100; vacío = nunca recurrir a la exploración completa).',
  'backup.options.incremental': 'Copia incremental (solo bloques cambiados)',
  'backup.options.baseImage': 'Base: {name}',
  'backup.options.noBaseImage':
    'No se encontró ninguna imagen existente: se ejecutará como copia completa.',
  'backup.options.resume': 'Reanudar una copia interrumpida si existe',
  'backup.options.resumeHint':
    'Si una copia anterior a este destino se interrumpió, se conservan sus particiones completadas y la ejecución continúa donde se detuvo en lugar de empezar de nuevo. Solo funciona con destinos locales.',
  'backup.options.passphrase': 'Frase de contraseña de cifrado:',
  'backup.options.passphrasePlaceholder': 'Déjela vacía para no cifrar',
  'backup.options.passphraseAria': 'Frase de contraseña de cifrado',
  'backup.options.passphraseConfirmAria': 'Confirmar la frase de contraseña de cifrado',
  'backup.options.passphraseHint':
    'AES-256-GCM por bloque. La frase de contraseña es necesaria para verificar o restaurar esta copia.',

  'backup.summary.virtualSource': 'Origen: archivo de disco virtual',
  'backup.summary.file': 'Archivo: {path}',
  'backup.summary.allPartitions': 'Particiones: todas (se resuelven al conectar el archivo)',
  'backup.summary.entireSystem': 'Origen: todo el sistema ({count} discos)',
  'backup.summary.noneFound': 'ninguno encontrado',
  'backup.summary.selectedDisks': 'Origen: {count} discos seleccionados (discos completos)',
  'backup.summary.disks': 'Discos: {models}',
  'backup.summary.sourceDisk': 'Disco de origen: {model}',
  'backup.summary.partitions': 'Particiones: {count}',
  'backup.summary.destination': 'Destino: {path}',
  'backup.summary.compression': 'Compresión: nivel {level} ({method}{threads})',
  'backup.summary.readLanes': 'Canales de lectura: {value}',
  'backup.summary.lanesExperimental': '{count} lecturas solapadas (experimental)',
  'backup.summary.lanesSequential': '1 (secuencial)',
  'backup.summary.verification': 'Verificación: {value}',
  'backup.summary.usedData': 'Solo datos usados: {value}',
  'backup.summary.liveFallback': 'Respaldo de captura en vivo: {value}',
  'backup.summary.usn': 'Diario USN: {value}',
  'backup.summary.incremental': 'Incremental: {value}',
  'backup.summary.resume': 'Reanudación: {value}',
  'backup.summary.encryption': 'Cifrado: {value}',
  'backup.state.enabled': 'Activado',
  'backup.state.disabled': 'Desactivado',
  'backup.state.enabledSkipFree': 'Activado (omite espacio libre)',
  'backup.state.disabledWholePartition': 'Desactivado (partición completa)',
  'backup.state.liveEnabled':
    'Activado (los volúmenes que VSS rechaza se capturan sin un punto en el tiempo)',
  'backup.state.liveDisabled': 'Desactivado (detener si no se puede congelar un volumen)',
  'backup.state.usnEnabledWithLimit': 'Activado (exploración completa por encima de {percent}%)',
  'backup.state.usnEnabledNoLimit': 'Activado (sin límite de respaldo)',
  'backup.state.usnDisabled': 'Desactivado (las incrementales leen todo)',
  'backup.state.fullBackup': 'Copia completa',
  'backup.state.resumeEnabled': 'Activado (continúa copias interrumpidas)',
  'backup.state.aes': 'AES-256-GCM',
  'backup.state.none': 'Ninguno',
  'backup.state.enabledThreads': ', {count} hilos',

  'backup.advice.title': 'Cierre primero las aplicaciones abiertas',
  'backup.advice.body':
    'Esta copia se toma de un Windows en ejecución, así que captura un estado consistente ante fallos: el mismo que deja un corte de energía, no un apagado limpio. Lo que una aplicación estuviera escribiendo en ese momento (el caso habitual es el perfil de un navegador) puede volver inservible tras una restauración, y Windows puede descartar lo que parezca dañado en el primer arranque. Los documentos y aplicaciones que haya cerrado están bien.',

  'backup.failure.title': 'La copia de seguridad falló',
  'backup.failure.tryAgain': 'Reintentar',
  'backup.failure.withoutSnapshot': 'Copiar sin instantánea',
  'backup.failure.backToSource': 'Volver al origen',
  'backup.progress.completeTitle': 'Copia de seguridad completada',
  'backup.progress.inProgress': 'Copia en curso',
  'backup.progress.diskLabel': 'Disco {current} de {total}: {model}',
  'backup.progress.resuming':
    'Reanudando una copia interrumpida: se conservan las particiones ya completadas.',
  'backup.progress.phase': 'Fase: {phase}',
  'backup.progress.percent': 'Progreso: {percent}%',
  'backup.progress.verifying': 'Verificando la imagen… {done} / {total} bloques',
  'backup.progress.currentPartition': 'Partición actual: {partition}',
  'backup.progress.eta': 'Tiempo restante: {duration}',
  'backup.progress.readSpeed': 'Velocidad de lectura: {speed}',
  'backup.progress.viewImage': 'Ver imagen',
  'backup.progress.continue': 'Continuar',
  'backup.progress.cancel': 'Cancelar copia',
  'backup.complete.title': 'Copia de seguridad completada',
  'backup.complete.success': '¡Su copia de seguridad se ha creado correctamente!',

  'backup.repo.journaled': 'Registrada: {image} — inmutable hasta {until}',
  'backup.repo.anchored': 'diario anclado fuera del equipo hasta la secuencia {seq}',
  'backup.error.failed': 'La copia de seguridad falló',

  'backup.network.scanning': 'Explorando la red…',
  'backup.network.emptyBefore': 'No se encontraron equipos. Introduzca arriba una ruta UNC o ',
  'backup.network.emptyAfter': ' en su lugar.',
  'backup.network.noShares': 'Sin recursos compartidos.',
  'backup.network.discoveryFailed': 'La detección falló',

  // Restore
  'restore.action.cancel': 'Cancelar',
  'restore.action.next': 'Siguiente',
  'restore.action.back': 'Atrás',
  'restore.action.done': 'Listo',
  'restore.action.close': 'Cerrar',
  'restore.action.browse': 'Examinar',
  'restore.action.check': 'Comprobar',
  'restore.action.useOneMiB': 'Usar 1 MiB',
  'restore.action.restartNow': 'Reiniciar ahora',
  'restore.action.restartLater': 'Reiniciar más tarde',
  'restore.action.cancelStaged': 'Cancelar la restauración preparada',
  'restore.action.details': 'Detalles…',
  'restore.action.startRestore': 'Iniciar restauración',
  'restore.action.startClone': 'Iniciar clonación',
  'restore.action.chooseDifferentTarget': 'Elegir otro destino',
  'restore.action.staging': 'Preparando…',
  'restore.action.restoreAfterReboot': 'Restaurar tras reiniciar en el entorno de recuperación…',
  'restore.action.hideMediaSteps': 'Ocultar los pasos para arrancar desde el medio',
  'restore.action.bootFromMedia': 'Arrancar desde el medio de recuperación en su lugar',

  'restore.title.restore': 'Restaurar copia de seguridad',
  'restore.title.clone': 'Clonar copia de seguridad',
  'restore.step.selectImage': 'Seleccionar imagen de copia',
  'restore.step.selectTargetDisk': 'Seleccionar disco de destino',
  'restore.step.selectTargetVirtualDisk': 'Seleccionar disco virtual de destino',
  'restore.step.options': 'Opciones de restauración',
  'restore.summary.restoreTitle': 'Resumen de la restauración',
  'restore.summary.cloneTitle': 'Resumen de la clonación',
  'restore.complete.restoreTitle': 'Restauración completada',
  'restore.complete.cloneTitle': 'Clonación completada',
  'restore.progress.restoreTitle': 'Restauración en curso',
  'restore.progress.cloneTitle': 'Clonación en curso',
  'restore.failure.title': 'La restauración falló',

  'restore.phase.readingImage': 'Leyendo la imagen',
  'restore.phase.writingTarget': 'Escribiendo en el destino',
  'restore.phase.completed': 'Completado',
  'restore.phase.failed': 'Fallido',
  'restore.phase.preparing': 'Preparando',

  'restore.error.preflightFailed': 'La comprobación previa falló',
  'restore.error.downloadFailed': 'La descarga falló',
  'restore.error.stagingFailed': 'La preparación de la restauración falló.',
  'restore.error.restartFailed': 'El comando de reinicio falló.',
  'restore.error.cancelStagedFailed': 'Cancelar la restauración preparada falló.',
  'restore.error.notCompleted': 'La restauración no se completó.',
  'restore.error.planCannotRun': 'Este plan no puede ejecutarse: vea el mensaje de arriba.',
  'restore.error.cannotRestore': 'No se puede restaurar: {error}',

  'restore.blocked.waiting': 'Esperando a que se valide el plan…',
  'restore.blocked.chooseTarget': 'Elija primero un destino.',
  'restore.blocked.enterPassphrase': 'Introduzca la frase de contraseña de la imagen en el paso anterior para restaurar.',
  'restore.blocked.acknowledge': 'Marque la confirmación de arriba para continuar.',
  'restore.blocked.generic': 'Esta restauración aún no puede iniciarse.',

  'restore.filter.allSupported': 'Todas las imágenes de copia compatibles',
  'restore.filter.backupImages': 'Imágenes de copia',
  'restore.filter.macrium': 'Imágenes de Macrium Reflect',
  'restore.filter.allFiles': 'Todos los archivos',
  'restore.filter.virtualDisks': 'Discos virtuales',

  'restore.image.label': 'Archivo de imagen de copia:',
  'restore.image.selectPlaceholder': 'Seleccione un archivo de imagen...',
  'restore.image.cloudLabel': 'Obtener de la nube (s3://, sftp://, ftp://)',
  'restore.image.fetching': 'Obteniendo…',
  'restore.image.fetch': 'Obtener',
  'restore.image.downloading':
    'Descargando {file} ({fileIndex}/{fileCount}) — {percent}% ({done} de {total})',
  'restore.image.staged':
    '{stagedFrom} preparado: la copia temporal se elimina al terminar la restauración.',
  'restore.image.infoTitle': 'Información de la imagen',
  'restore.image.totalSize': 'Tamaño total: {size}',
  'restore.image.partitions': 'Particiones: {count}',
  'restore.image.backupDate': 'Fecha de la copia: {date}',
  'restore.image.typeIncremental': 'Tipo: incremental {base}',
  'restore.image.baseSuffix': '(base: {name})',
  'restore.image.typeFull': 'Tipo: completa',
  'restore.image.encryption': 'Cifrado: {value}',
  'restore.state.none': 'Ninguno',
  'restore.state.aes': 'AES-256-GCM',

  'restore.target.physicalDisk': 'Disco físico',
  'restore.target.virtualDisk': 'Disco virtual (VHD / VHDX)',
  'restore.target.warningVirtual':
    '¡Advertencia: la restauración escribe en el archivo de disco virtual y sobrescribe su contenido!',
  'restore.target.warningDisk':
    '¡Advertencia: restaurar sobrescribe las particiones seleccionadas del disco de destino con el contenido de la imagen!',
  'restore.target.loading': 'Cargando discos...',
  'restore.target.size': 'Tamaño: {size}',
  'restore.target.partitions': 'Particiones: {count}',
  'restore.target.vhdFileLabel': 'Archivo de disco virtual (.vhd / .vhdx):',
  'restore.target.sizeLabel': 'Tamaño (GB):',
  'restore.target.typeLabel': 'Tipo:',
  'restore.target.dynamic': 'Dinámico (crece a medida que se escribe)',
  'restore.target.fixed': 'Fijo (reserva el tamaño completo)',
  'restore.target.vhdHint':
    'El tamaño solo se usa cuando hay que crear el archivo: la capacidad de un archivo existente se aprovecha tal cual. Un archivo nuevo recibe una tabla de particiones nueva para que los volúmenes restaurados aparezcan en Windows.',
  'restore.target.partitionTitle': 'Seleccionar particiones a restaurar',
  'restore.target.partitionInfo': 'Partición {index} - {size} ({fsType})',
  'restore.target.partitionSizeTitle':
    'Tamaño de destino en GB. Déjelo vacío para conservar el tamaño capturado; un valor menor reduce el sistema de archivos NTFS.',
  'restore.target.unitGb': 'GB',
  'restore.target.minSize': '(mín. {size})',

  'restore.placement.warningStrong':
    'Esta imagen no registra dónde empezaba la partición seleccionada en el disco de origen.',
  'restore.placement.warningBody':
    ' Para esta restauración es obligatorio introducir un desplazamiento inicial de destino. Este aviso es normal para este tipo de imagen y no significa que la unidad de destino no sea adecuada.',
  'restore.placement.offsetLabel': 'Desplazamiento de destino de la partición {index} (bytes):',
  'restore.placement.offsetAria': 'Desplazamiento de destino de la partición {index} en bytes',
  'restore.placement.hint':
    'Use el desplazamiento que coincida con el diseño de la unidad de destino. «Usar 1 MiB» rellena 1048576 bytes, un desplazamiento habitual de la primera partición; elíjalo solo si ese es el diseño que desea. Un desplazamiento desconocido nunca se supone 0, y una tabla GPT nueva no puede colocar una partición en el byte 0. Cambiarlo requiere la confirmación de diseño destructivo en el paso siguiente.',

  'restore.preflight.passwordProtected': 'Esta imagen está protegida con contraseña.',
  'restore.preflight.imagePassphrase': 'Frase de contraseña de la imagen',
  'restore.preflight.checkingPassphrase': 'Comprobando la frase de contraseña…',
  'restore.preflight.passphraseHint':
    'Pulse Intro o Comprobar para usar esta frase de contraseña. La clave se deriva en la aplicación; solo la clave derivada se pasa al helper elevado.',
  'restore.preflight.checkingTarget': 'Comprobando el disco de destino…',
  'restore.preflight.recoveryPassword': 'Contraseña de recuperación de {letter}: (48 dígitos)',
  'restore.preflight.recoveryPasswordAria': 'Contraseña de recuperación de BitLocker para {letter}',
  'restore.preflight.unlocking': 'Desbloqueando…',
  'restore.preflight.unlock': 'Desbloquear',
  'restore.preflight.unlockNotice': 'Volumen {letter}: desbloqueado. Volviendo a comprobar la restauración…',
  'restore.preflight.unlockHint':
    'Desbloquear cuesta una confirmación de UAC en Windows. La contraseña se pasa al helper elevado solo en su entorno: nunca se escribe en disco.',
  'restore.preflight.required': 'Obligatorio',
  'restore.preflight.targetCapacity': 'Capacidad de destino',
  'restore.preflight.target': 'Destino',
  'restore.preflight.virtualDiskFallback': 'Disco virtual',
  'restore.preflight.diskFallback': 'Disco {index}',
  'restore.preflight.systemStrong': 'Este es el disco desde el que se ejecuta Windows.',
  'restore.preflight.systemBody':
    ' Una restauración no puede ejecutarse desde una sesión de Windows en vivo: el volumen del sistema no se puede desbloquear para escritura, así que fallaría (y podría dejar el disco parcialmente escrito).',
  'restore.preflight.chooseHow': 'Elija cómo continuar:',
  'restore.preflight.mediaStep1Before': 'Cree un lápiz de recuperación arrancable en ',
  'restore.preflight.mediaStep1Strong': 'Medio',
  'restore.preflight.mediaStep1After': '.',
  'restore.preflight.mediaStep2': 'Arranque este equipo desde ese lápiz.',
  'restore.preflight.mediaStep3':
    'Ejecute la restauración desde el asistente que se inicia: entonces no hay nada de Windows en ejecución, así que el disco puede escribirse.',
  'restore.preflight.stagingNote': 'Preparando la restauración para el reinicio en el entorno de recuperación…',
  'restore.preflight.stagedBody':
    'Preparada. En el próximo reinicio el equipo arranca una vez en el entorno de recuperación de OPBS y la restauración se ejecuta allí automáticamente: puede cancelarla en los primeros 10 segundos de ese arranque. El resultado se informa la próxima vez que OPBS se inicie.',
  'restore.preflight.bitLockerSuspended':
    'La protección de BitLocker está suspendida durante un arranque para que la restauración pueda escribir el volumen.',
  'restore.preflight.restarting': 'Reiniciando…',
  'restore.preflight.stagedCollapsed':
    'Hay una restauración preparada: se ejecutará automáticamente en el próximo reinicio.',
  'restore.preflight.partitionCount': 'El disco de destino ya tiene {count} partición(es).',
  'restore.preflight.overwriteExisting': ' La restauración sobrescribe los datos existentes en su lugar.',
  'restore.preflight.partialWrite':
    ' Esta restauración solo escribe las {count} partición(es) seleccionadas de vuelta en sus desplazamientos originales: la tabla de particiones y las particiones no seleccionadas quedan intactas.',
  'restore.preflight.selectedWord': 'seleccionadas',
  'restore.preflight.writeTableScheme':
    'Esta restauración escribe una tabla de particiones {scheme} nueva y borra el diseño actual del disco de destino.',
  'restore.preflight.targetFileExists':
    'Ya existe un archivo de disco virtual en esta ruta: la restauración sobrescribe su contenido.',
  'restore.preflight.sameDisk':
    'El disco de destino coincide con el disco del que se capturó la imagen. La restauración sobrescribe el origen.',
  'restore.preflight.encryptedPassphrase':
    'Esta imagen está cifrada. Introduzca la frase de contraseña para restaurarla.',

  'restore.options.incremental': 'Incluir los deltas incrementales hasta esta imagen',
  'restore.options.clearFreeSpace': 'Borrar el espacio libre después de restaurar',
  'restore.options.clearHint':
    'Rellena con ceros cada bloque que no está en la imagen para que los archivos creados después de la copia no sobrevivan (ni siquiera con herramientas de recuperación). Esto escribe todo el espacio libre del destino y puede tardar horas en unidades lentas: desmárquelo para una restauración mucho más rápida que omita la limpieza.',
  'restore.options.passphraseLabel': 'Frase de contraseña de la imagen:',
  'restore.options.passphraseChecked':
    'Comprobada en el paso anterior y usada para esta restauración. Vuelva atrás para cambiarla.',
  'restore.options.passphraseMissing':
    'Aún no se ha comprobado ninguna frase de contraseña. Vuelva atrás e introdúzcala antes de empezar.',
  'restore.ack.full': 'Sí, entiendo que {detail}',
  'restore.ack.virtualDisk':
    'el archivo de disco virtual se sobrescribirá y los datos existentes en él se perderán.',
  'restore.ack.writeTable':
    'el disco de destino se sobrescribirá de forma permanente y los datos existentes se perderán.',
  'restore.ack.partitions':
    'las particiones seleccionadas se sobrescribirán con el contenido de la imagen.',
  'restore.summary.sourceImage': 'Imagen de origen: {path}',
  'restore.summary.target': '{label}: {target} ({size})',
  'restore.summary.targetVirtualDisk': 'Disco virtual de destino',
  'restore.summary.targetDisk': 'Disco de destino',
  'restore.summary.partitions': 'Particiones a restaurar: {count}',
  'restore.summary.requiredSpace': 'Espacio necesario: {size}',
  'restore.summary.clearFreeSpace': 'Borrar espacio libre: {value}',
  'restore.summary.clearYes': 'Sí (más lento, minucioso)',
  'restore.summary.clearNo': 'No (rápido)',
  'restore.system.hintBefore':
    'Una restauración no puede ejecutarse desde Windows hacia este disco, así que el botón ofrece el camino posible: la restauración se prepara y se ejecuta en el entorno de recuperación tras un reinicio. Sus opciones de arriba van con ella. Para usar el medio de recuperación en su lugar, vaya',
  'restore.system.hintBackStrong': ' Atrás',
  'restore.system.hintAfter': ' y elija «Arrancar desde el medio de recuperación en su lugar».',

  'restore.progress.phase': 'Fase: {phase}',
  'restore.progress.percent': 'Progreso: {percent}%',
  'restore.progress.current': 'Actual: {partition}',
  'restore.progress.bytes': '{done} de {total}',
  'restore.progress.speed': 'Velocidad: {speed}',
  'restore.progress.eta': 'Tiempo restante: {duration}',
  'restore.progress.lockedNote':
    'El volumen de destino está bloqueado y oculto temporalmente del Explorador mientras se escribe: reaparecerá cuando termine la restauración. Es normal.',
  'restore.progress.cancel': 'Cancelar restauración',

  'restore.complete.cloneSuccess':
    'El disco se ha clonado correctamente desde la imagen de copia.',
  'restore.complete.systemSuccess': '¡Su sistema se ha restaurado correctamente!',
  'restore.complete.restoreSuccess': '¡Restauración completada correctamente!',
  'restore.complete.restartRequired': 'Reinicie el equipo para completar el proceso.',
  'restore.complete.noRestart':
    'No hace falta reiniciar para esta unidad. Los volúmenes restaurados están listos: ábralos en el Explorador de archivos o en Administración de discos.',
  'restore.complete.wrote': 'Se escribieron {size}{targets}{duration}.',
  'restore.complete.wroteTargets': ' en {count} partición(es)',
  'restore.complete.wroteDuration': ' en {seconds}s',
  'restore.complete.cleared':
    'Se borraron {count} bloques de espacio libre que no estaban en la imagen, así que los archivos creados después de la copia han desaparecido.',
  'restore.complete.cacheHint':
    'Si un archivo sigue apareciendo en el Explorador, expulse la unidad y vuelva a conectarla (o reinicie) para que Windows descarte su caché.',
  'restore.complete.warnings': 'Advertencias',
  'restore.complete.drillFailures': 'La prueba de restauración informó fallos',

  // Dashboard
  'dashboard.title': 'Panel',
  'dashboard.stats.systemDisks': 'Discos del sistema',
  'dashboard.stats.totalStorage': 'Almacenamiento total',
  'dashboard.stats.usedStorage': 'Almacenamiento usado',
  'dashboard.stats.backupCount': 'Número de copias',
  'dashboard.actions.partitionCopy': 'Copiar partición',
  'dashboard.actions.diskTools': 'Herramientas de disco',
  'dashboard.actions.note':
    'Arrastre particiones para copiarlas, o ejecute comprobaciones de estado del disco y reparación del MBR.',

  'dashboard.winfsp.title': 'Tiempo de ejecución de WinFsp no instalado',
  'dashboard.winfsp.body': 'Necesario para montar particiones de copia como unidades de solo lectura.',
  'dashboard.winfsp.installing': 'Instalando… (confirme el aviso de UAC)',
  'dashboard.winfsp.installingShort': 'Instalando…',
  'dashboard.winfsp.install': 'Instalar WinFsp ahora',
  'dashboard.helper.title': 'Automatización de copias no activada',
  'dashboard.helper.body':
    'Registre la tarea helper una vez para que las copias se ejecuten sin un aviso de UAC. Las copias programadas a las 2 de la madrugada fallarán sin esto.',
  'dashboard.helper.registering': 'Registrando…',
  'dashboard.helper.register': 'Registrar la tarea helper',

  'dashboard.analytics.title': 'Análisis de copias',
  'dashboard.analytics.diskCaptured': 'Disco capturado',
  'dashboard.analytics.imageStorage': 'Almacenamiento de imágenes',
  'dashboard.analytics.avgCompression': 'Compresión media',
  'dashboard.analytics.destinations': 'Destinos',

  'dashboard.table.destination': 'Destino',
  'dashboard.table.images': 'Imágenes',
  'dashboard.table.chains': 'Cadenas',
  'dashboard.table.compression': 'Compresión',
  'dashboard.table.bestChainEfficiency': 'Mejor eficiencia de cadena',
  'dashboard.table.lastScrub': 'Última verificación',
  'dashboard.table.status': 'Estado',
  'dashboard.table.totalRepaired': 'Total reparado',
  'dashboard.table.corruptImages': 'Imágenes dañadas',
  'dashboard.table.missingBases': 'Bases faltantes',
  'dashboard.table.chainStatus': 'Estado de la cadena',
  'dashboard.table.tamperCheck': 'Comprobación de manipulación',
  'dashboard.table.driftVsManifest': 'Desviación frente al manifiesto',
  'dashboard.table.reliability': 'Fiabilidad',
  'dashboard.table.freeSpace': 'Espacio libre',
  'dashboard.table.coverage': 'Cobertura (verificado / paridad / verificación de datos)',
  'dashboard.table.lastDrill': 'Última prueba',
  'dashboard.table.smart': 'SMART',
  'dashboard.table.writePerf': 'Rendimiento de escritura',
  'dashboard.table.disk': 'Disco',
  'dashboard.table.model': 'Modelo',
  'dashboard.table.size': 'Tamaño',
  'dashboard.table.volumes': 'Volúmenes',
  'dashboard.table.health': 'Salud',
  'dashboard.table.details': 'Detalles',
  'dashboard.table.history': 'Historial',
  'dashboard.table.latest': 'Más reciente',
  'dashboard.table.signal': 'Señal',
  'dashboard.table.newestImage': 'Imagen más reciente',
  'dashboard.table.prunePreview': 'Vista previa de depuración',
  'dashboard.table.name': 'Nombre',
  'dashboard.table.date': 'Fecha',
  'dashboard.table.type': 'Tipo',

  'dashboard.status.ok': 'correcto',
  'dashboard.status.needsAttention': 'requiere atención',
  'dashboard.status.never': 'nunca',
  'dashboard.status.neverScrubbed': 'nunca verificada',
  'dashboard.status.noManifest': 'sin manifiesto',
  'dashboard.status.clean': 'limpia',
  'dashboard.status.drifted': 'desviada',
  'dashboard.status.broken': 'dañada',
  'dashboard.status.tested': 'probada',
  'dashboard.status.neverTested': 'nunca probada',
  'dashboard.status.healthy': 'saludable',
  'dashboard.status.atRisk': 'en riesgo',
  'dashboard.status.offline': 'sin conexión',
  'dashboard.status.failed': 'fallida',
  'dashboard.status.notAvailable': 'n/d',
  'dashboard.status.noAnomalies': 'sin anomalías',
  'dashboard.status.incremental': 'Incremental',
  'dashboard.status.full': 'Completa',
  'dashboard.status.verified': 'verificada',
  'dashboard.status.unverified': 'sin verificar',
  'dashboard.status.drillTested': 'probada con restauración',

  'dashboard.scrub.title': 'Estado de la verificación de datos',
  'dashboard.scrub.runNow': 'Ejecutar verificación ahora',
  'dashboard.scrub.starting': 'Iniciando…',
  'dashboard.integrity.title': 'Integridad de las copias',
  'dashboard.integrity.compactChains': 'Compactar cadenas',
  'dashboard.integrity.compacting': 'Compactando {percent}%…',
  'dashboard.integrity.note':
    'Las cadenas con bases delta faltantes o desviación del manifiesto no son restaurables / no son fiables: investíguelas antes de confiar en una restauración.',
  'dashboard.integrity.deleted': '{count} eliminados, ',
  'dashboard.integrity.modified': '{count} modificados, ',
  'dashboard.integrity.unexpected': '{count} inesperados',

  'dashboard.storage.title': 'Estado del almacenamiento',
  'dashboard.storage.noteBefore':
    'Destinos en riesgo marcados para revisión: vea la CLI ',
  'dashboard.storage.noteAfter':
    ' para más detalles, o ejecute una verificación de datos / una prueba en el destino marcado.',
  'dashboard.storage.coverageTitle':
    '{verified} verificadas, {parity} protegidas con paridad, {scrubbed} verificadas en datos',
  'dashboard.storage.perfTitle': '{write} MiB/s escritura, {read} MiB/s lectura',
  'dashboard.storage.perfTitleAt': '{write} MiB/s escritura, {read} MiB/s lectura ({at})',
  'dashboard.storage.smartUnavailable':
    'Datos SMART no disponibles (la unidad puede no admitirlos o requerir elevación)',
  'dashboard.storage.free': '{free} libres',
  'dashboard.storage.freeOf': '{free} libres de {total}',
  'dashboard.storage.test': 'Probar',
  'dashboard.storage.running': 'Ejecutando…',

  'dashboard.media.title': 'Estado del medio',
  'dashboard.media.note':
    'Una unidad de almacenamiento informa problemas SMART. Se rechazan las copias que escriban en ella hasta que la unidad esté sana: sustituya o revise el medio antes de confiar en él.',
  'dashboard.media.wear': '{percent}% de desgaste',
  'dashboard.media.badSectors': '{count} sectores defectuosos',

  'dashboard.anomalies.title': 'Detección de anomalías',
  'dashboard.anomalies.noteBefore':
    'Se detectaron desviaciones frente al historial de ejecuciones: vea la CLI ',
  'dashboard.anomalies.noteAfter':
    ' para los detalles completos de la línea base, y verifique el origen, los discos y la retención antes de continuar.',
  'dashboard.anomalies.runs': '{count} ejecución(es)',
  'dashboard.anomalies.cadence': 'cadencia de ~{days} d',
  'dashboard.anomalies.tooFewRuns': 'muy pocas ejecuciones',
  'dashboard.anomalies.noCadence': 'sin cadencia',

  'dashboard.destinations.title': 'Destinos de copia',
  'dashboard.destinations.ago': 'hace {days} d',
  'dashboard.destinations.wouldPrune': '{count} se depurarían',
  'dashboard.destinations.inRetention': 'dentro de la retención',

  'dashboard.recent.title': 'Copias recientes',
  'dashboard.recent.scanFolder': 'Escanear carpeta de copias…',
  'dashboard.recent.selected': '{count} seleccionadas',
  'dashboard.recent.open': 'Abrir',
  'dashboard.recent.restore': 'Restaurar',
  'dashboard.recent.clone': 'Clonar',
  'dashboard.recent.storeToCloud': 'Guardar en la nube',
  'dashboard.recent.storeToExternal': 'Guardar en unidad externa',
  'dashboard.recent.loading': 'Cargando copias…',
  'dashboard.recent.emptyBefore': 'Aún no se encontraron copias. Cree su primera copia, o',
  'dashboard.recent.emptyScanLink': 'escanee una carpeta de copias',
  'dashboard.recent.emptyAfter': 'para listar las imágenes existentes.',
  'dashboard.recent.drillPassed': 'Prueba de restauración superada {when}',

  'dashboard.message.scrubStarted':
    'Verificación de datos iniciada en segundo plano para {count} destino(s)',
  'dashboard.message.scrubFailed': 'No se pudo iniciar la verificación',
  'dashboard.message.compactNone': 'No hay cadenas delta que compactar',
  'dashboard.message.compactResult': 'Se compactaron {compacted} de {total} cadena(s). ',
  'dashboard.message.compactSkipped': '{count} omitidas ({error}). ',
  'dashboard.message.compactKept':
    'Los miembros antiguos de la cadena se conservan: la retención los elimina con el tiempo.',
  'dashboard.message.compactFailed': 'No se pudieron compactar las cadenas',
  'dashboard.message.perfDone':
    'Prueba de escritura para {directory} completada: {write} MiB/s escritura, {read} MiB/s lectura.',
  'dashboard.message.perfFailed': 'La prueba de escritura para {directory} falló: {error}',
  'dashboard.message.perfError': 'No se pudo ejecutar la prueba de escritura para {directory}',
  'dashboard.message.winfspFailed': 'La instalación de WinFsp falló.',
  'dashboard.message.uploading': 'Subiendo a la nube…',
  'dashboard.message.uploaded': '{count} imagen(es) subidas a la nube.',
  'dashboard.message.uploadFailed': 'No se pudieron subir {count} imagen(es).',
  'dashboard.message.copying': 'Copiando a unidad externa…',
  'dashboard.message.copied': '{count} archivo(s) de imagen copiados a {dir}',
  'dashboard.error.unknown': 'error desconocido',

  // Config Builder
  'config.title': 'Asistente de configuración',
  'config.intro.before': 'Cree archivos de configuración de trabajos para la CLI sin interfaz (',
  'config.intro.after':
    '), tareas programadas de Windows y restauraciones WinPE preparadas. La vista previa se actualiza mientras escribe: cópiela o guárdela como archivo.',
  'config.tab.backup': 'Copia',
  'config.tab.restore': 'Restauración',
  'config.tab.clone': 'Clonación',
  'config.tab.drill': 'Prueba',
  'config.tab.schedule': 'Programación',

  'config.filter.json': 'Archivos JSON',
  'config.filter.opbs': 'Imágenes OPBS',
  'config.filter.all': 'Todos los archivos',
  'config.filter.backupImages': 'Imágenes de copia',
  'config.filter.macrium': 'Imágenes de Macrium Reflect',
  'config.filter.virtualDisks': 'Discos virtuales',

  'config.common.loadingDisks': 'Cargando discos…',
  'config.common.selectDisk': 'Seleccione un disco…',
  'config.common.diskOption': 'Disco {index} — {model} ({size})',
  'config.common.noPartitions': 'No se encontraron particiones en el disco {index}.',
  'config.common.partition': 'Partición {index}',
  'config.common.partitionSystem': 'sistema',
  'config.common.partitionBoot': 'arranque',
  'config.common.unknown': 'Desconocido',
  'config.common.imagePartition': 'Partición {index} · {size} · {fs}',
  'config.common.selectAll': 'Seleccionar todo',
  'config.common.clear': 'Limpiar',
  'config.common.browse': 'Examinar…',
  'config.common.sourceDisk': 'Disco de origen',
  'config.common.targetDisk': 'Disco de destino',
  'config.common.partitionsToImage': 'Particiones a incluir en la imagen',
  'config.common.partitionsToRestore': 'Particiones a restaurar',
  'config.common.partitionsToClone': 'Particiones a clonar',
  'config.common.partitionsToDrill': 'Particiones a probar',
  'config.common.partitionTable': 'Tabla de particiones',
  'config.common.defaultAuto': 'Predeterminado (automático)',
  'config.common.imageFile': 'Archivo de imagen',
  'config.common.imagePlaceholder': 'D:\\OPBS\\opbs-disk0-….opbs',
  'config.common.destinationPlaceholder': 'D:\\OPBS',
  'config.common.verifyBeforeWrite': 'Verificar la imagen antes de escribir',
  'config.common.usedBlocksOnly': 'Solo bloques usados (omitir espacio libre, NTFS)',
  'config.common.threads': 'Hilos (0 = síncrono)',
  'config.common.scratchTargetDisk': 'Disco de destino de pruebas',

  'config.backup.destination': 'Carpeta de destino',
  'config.backup.chooseDestination': 'Elegir destino de la copia',
  'config.backup.imageName': 'Nombre de la imagen (opcional)',
  'config.backup.imageNamePlaceholder': 'opbs-disk0 (con marca de tiempo si está vacío)',
  'config.backup.compression': 'Compresión',
  'config.backup.compressionZstd': 'zstd (recomendado)',
  'config.backup.compressionDeflate': 'deflate',
  'config.backup.level': 'Nivel (0–9)',
  'config.backup.verifyAfterWrite': 'Verificar la imagen después de escribir',
  'config.backup.advanced': 'Opciones avanzadas',
  'config.backup.readLanes': 'Canales de lectura (experimental)',
  'config.backup.vssConsistency': 'Consistencia de la instantánea VSS',
  'config.backup.vssApplication': 'Consistente con la aplicación (predeterminado)',
  'config.backup.vssCrash': 'Consistente ante fallos (más rápido, sin escritores)',
  'config.backup.usnJournal': 'Diario USN (seguimiento incremental de bloques cambiados)',
  'config.backup.usnThreshold': 'Umbral de exploración completa de USN (%)',
  'config.backup.usnNoLimit': 'Sin límite',
  'config.backup.resume': 'Reanudar una imagen interrumpida si existe',
  'config.backup.baseImage': 'Imagen base incremental (opcional)',
  'config.backup.baseImagePlaceholder': 'D:\\OPBS\\previous-image.opbs',
  'config.backup.passphrase': 'Frase de contraseña de cifrado (opcional)',
  'config.backup.passphrasePlaceholder': 'Vacío = sin cifrado',
  'config.backup.passphraseAria': 'Frase de contraseña de cifrado',
  'config.backup.passphraseConfirmAria': 'Confirmar la frase de contraseña de cifrado',

  'config.restore.target': 'Destino',
  'config.restore.physicalDisk': 'Disco físico',
  'config.restore.virtualDisk': 'Disco virtual (VHD / VHDX)',
  'config.restore.vhdFile': 'Archivo de disco virtual',
  'config.restore.vhdPlaceholder': 'D:\\VMs\\restore-target.vhdx',
  'config.restore.sizeGb': 'Tamaño (GB)',
  'config.restore.type': 'Tipo',
  'config.restore.dynamic': 'Dinámico (crece a medida que se escribe)',
  'config.restore.fixed': 'Fijo (reserva el tamaño completo)',
  'config.restore.sizeHint':
    'El tamaño solo se usa cuando hay que crear el archivo: la capacidad de un archivo existente se aprovecha tal cual.',
  'config.restore.noPartitionsInImage': 'No se encontraron particiones en esta imagen.',
  'config.restore.couldNotRead': 'No se pudo leer esa imagen.',
  'config.restore.pickImage': 'Elija un archivo de imagen para listar sus particiones.',
  'config.restore.applyDeltas': 'Aplicar la cadena de deltas (restaurar el estado más reciente)',
  'config.restore.writeTable': 'Escribir la tabla de particiones (desmarque para escribir solo bloques sin formato)',
  'config.restore.verifyAfter': 'Verificar después de restaurar (releer cada bloque y comparar los CRC)',
  'config.restore.sameDisk': 'Confirmar la restauración en el mismo disco (sobrescribe el disco del que proviene la imagen)',
  'config.restore.passphrase': 'Frase de contraseña de la imagen (si está cifrada)',
  'config.restore.passphraseAria': 'Frase de contraseña de la imagen',

  'config.clone.writeTable': 'Escribir la tabla de particiones (desmarque para copiar solo bloques sin formato)',
  'config.clone.sameDisk': 'Confirmar la clonación en el mismo disco (el destino es el disco de origen)',

  'config.drill.applyDeltas': 'Aplicar la cadena de deltas',
  'config.drill.hint':
    'La prueba siempre valida los sistemas de archivos después de escribir: solo termina con 0 cuando la restauración y la validación son correctas.',

  'config.schedule.taskType': 'Tipo de tarea',
  'config.schedule.modeBackup': 'Copia (ejecuta un config.json elevado)',
  'config.schedule.modeVerify': 'Verificar imágenes en una carpeta',
  'config.schedule.modeDrill': 'Prueba de restauración en un disco de pruebas',
  'config.schedule.taskName': 'Nombre de la tarea',
  'config.schedule.taskNamePlaceholder': 'OPBS nocturno',
  'config.schedule.configFile': 'Archivo de configuración',
  'config.schedule.configPlaceholder': 'D:\\configs\\job-backup.json',
  'config.schedule.imageDir': 'Carpeta de imágenes',
  'config.schedule.chooseDir': 'Elegir carpeta de imágenes',
  'config.schedule.scope': 'Alcance',
  'config.schedule.newest': 'Solo la imagen más reciente',
  'config.schedule.all': 'Todas las imágenes',
  'config.schedule.trigger': 'Desencadenador',
  'config.schedule.daily': 'Diariamente a una hora',
  'config.schedule.login': 'Al iniciar sesión',
  'config.schedule.time': 'Hora (HH:MM)',
  'config.schedule.runAs': 'Ejecutar como',
  'config.schedule.runDefault': 'Predeterminado (privilegios máximos)',
  'config.schedule.runSystem': 'Cuenta SYSTEM (--as-system)',
  'config.schedule.runUser': 'Usuario actual, sin elevación (--run-as-user)',
  'config.schedule.hint':
    'La tarea ejecuta la CLI sin interfaz directamente: sin aviso de UAC en ejecución. Ejecute el comando de abajo en un símbolo del sistema elevado para registrarla',
  'config.schedule.hintBackup': ' — cree primero el archivo de configuración en la pestaña Copia.',
  'config.schedule.hintEnd': '.',

  'config.preview.command': 'Comando',
  'config.preview.json': 'Vista previa JSON',
  'config.missing.prefix': 'Aún necesario: ',
  'config.missing.separator': ', ',
  'config.missing.sourceDisk': 'disco de origen',
  'config.missing.partitions': 'particiones',
  'config.missing.destination': 'destino',
  'config.missing.passphrase': 'reescritura de la frase de contraseña que coincida',
  'config.missing.imagePath': 'ruta de la imagen',
  'config.missing.targetDisk': 'disco de destino',
  'config.missing.virtualDiskFile': 'archivo de disco virtual',
  'config.missing.taskName': 'nombre de la tarea',
  'config.missing.configFile': 'archivo de configuración',
  'config.missing.imageDirectory': 'carpeta de imágenes',
  'config.missing.scratchDisk': 'disco de pruebas',
  'config.missing.runTime': 'hora de ejecución',

  'config.action.load': 'Cargar…',
  'config.action.saveAs': 'Guardar como…',
  'config.action.copyCommand': 'Copiar comando',
  'config.action.copyJson': 'Copiar JSON',

  'config.message.loaded': '{path} cargado',
  'config.message.loadFailed': 'No se pudo cargar la configuración: {error}',
  'config.message.saved': '{path} guardado',
  'config.message.saveFailed': 'No se pudo guardar la configuración: {error}',
  'config.message.copiedCommand': 'Comando copiado al portapapeles',
  'config.message.copiedJson': 'JSON copiado al portapapeles',
  'config.message.copyFailed': 'No se pudo copiar: {error}',
  'config.message.passphraseMismatch': 'Las frases de contraseña no coinciden: vuelva a escribirlas para confirmar.'
};
