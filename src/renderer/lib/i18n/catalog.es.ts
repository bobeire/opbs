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

  'settings.save': 'Guardar configuración'
};
