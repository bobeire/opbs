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
  'toast.error.body': 'Error desconocido'
};
