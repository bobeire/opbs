/**
 * Spanish translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const es: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Archivo',
  'main.menu.newBackup': 'Nueva copia de seguridad',
  'main.menu.restore': 'Restaurar',
  'main.menu.browseFiles': 'Examinar archivos',
  'main.menu.help': 'Ayuda',
  'main.menu.about': 'Acerca de OPBS',
  'main.menu.website': 'Sitio web',
  'main.menu.checkForUpdates': 'Buscar actualizaciones',

  'main.quit.keepOpen': 'Mantener OPBS abierto',
  'main.quit.quitAnyway': 'Salir de todos modos',
  'main.quit.title': 'Operación en curso',
  'main.quit.message': 'Todavía hay una operación en ejecución.',
  'main.quit.detail':
    'Si cierra OPBS ahora, puede detenerla. Mantenga la ventana abierta hasta que termine o salga de todos modos.',

  'main.about.windowTitle': 'Acerca de OPBS',
  'main.about.version': 'Versión {version}',
  'main.about.description':
    'Herramienta de creación de imágenes y copia de seguridad de discos compatible con Macrium&nbsp;Reflect, copias programadas, almacenamiento en la nube y exploración de imágenes en solo lectura.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Exportar la configuración de OPBS',
  'main.dialog.importSettings': 'Importar la configuración de OPBS',
  'main.dialog.saveLog': 'Guardar el registro de OPBS',

  'main.notify.warningSuffix': ' con {count} advertencia(s)',
  'main.notify.moreSuffix': ' (+{count} más)',
  'main.notify.unknownError': 'Error desconocido',

  'main.notify.backup.titleSuccess': 'Copia de seguridad de OPBS completada',
  'main.notify.backup.titleFailure': 'Copia de seguridad de OPBS fallida',
  'main.notify.backup.bodySuccess': 'Copia de seguridad completada{warnings} — {bytes} escritos.',

  'main.notify.restore.titleSuccess': 'Restauración de OPBS completada',
  'main.notify.restore.titleFailure': 'Restauración de OPBS fallida',
  'main.notify.restore.bodySuccess':
    'Restauración completada{warnings} — {targets} destino(s), {bytes} escritos.',

  'main.dialog.saveVmDisk': 'Guardar disco de VM',
  'main.dialog.vmDiskFilter': 'Disco virtual (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Disco de VM de OPBS listo',
  'main.notify.vmDisk.titleFailure': 'Error de conversión a disco de VM de OPBS',
  'main.notify.vmDisk.bodySuccess': 'Disco de VM listo{warnings} - {bytes} escritos en {path}.',

  'main.notify.clone.titleSuccess': 'Clonación de OPBS completada',
  'main.notify.clone.titleFailure': 'Clonación de OPBS fallida',
  'main.notify.clone.bodySuccess': 'Clonación completada{warnings} — {targets} destino(s), {bytes} copiados.',

  'main.notify.fileBackup.titleSuccess': 'Copia de archivos de OPBS completada',
  'main.notify.fileBackup.titleSuccessDryRun': 'Simulación de copia de archivos de OPBS completada',
  'main.notify.fileBackup.titleFailure': 'Copia de archivos de OPBS fallida',
  'main.notify.fileBackup.bodySuccess':
    'Copia de archivos{dryRun} completada{warnings} — {bytes} leídos, {files} archivo(s).',
  'main.notify.fileBackup.dryRunSuffix': ' (simulación)',
  'main.notify.fileBackup.failureFallback': 'La copia de archivos no se completó',

  'main.notify.fileRestore.titleSuccess': 'Restauración de archivos de OPBS completada',
  'main.notify.fileRestore.titleFailure': 'Restauración de archivos de OPBS fallida',
  'main.notify.fileRestore.bodySuccess':
    'Restauración de archivos completada{warnings} — {count} archivo(s) restaurados en {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS completado',
  'main.notify.scheduled.titleFailure': 'OPBS fallido',
  'main.notify.scheduled.bodySuccess': '{name} terminó de escribir {mb} MB en {dir}',
  'main.notify.scheduled.bodyFailure': '{name} falló: {error}',
  'main.notify.scheduled.retryingTitle': 'Reintentando la copia programada de OPBS',
  'main.notify.scheduled.retryingBody':
    '{name} falló y se reintentará ({attempt}/{max}) en {minutes} min: {message}',

  'main.notify.verify.title': 'VERIFICACIÓN de OPBS FALLIDA',
  'main.notify.verify.body':
    '{count} imagen(es) fallaron la verificación en {dir}. La restauración puede ser imposible.',

  'main.notify.scrub.title': 'VERIFICACIÓN DE DATOS de OPBS FALLIDA',
  'main.notify.scrub.body':
    '{count} imagen(es) siguen fallando la verificación de datos en {dir} tras {repaired} reparación(es) de paridad. La restauración puede ser imposible.',

  'main.notify.migrateDrill.title': 'SIMULACIÓN DE MIGRACIÓN de OPBS FALLIDA',
  'main.notify.migrateDrill.body': 'La simulación del plan de migración para {name} falló: {error}',

  'main.notify.imageProtection.title': 'PROTECCIÓN DE IMÁGENES de OPBS FALLIDA',
  'main.notify.imageVerify.title': 'VERIFICACIÓN DE IMÁGENES de OPBS FALLIDA',

  'main.notify.headlessVerify.title': 'Verificación de OPBS',
  'main.notify.headlessVerify.ok': 'Verificado: {blocks} bloque(s) comprobados correctamente.',
  'main.notify.headlessVerify.failedDetailed': 'Verificación fallida: {error}.',
  'main.notify.headlessVerify.failed': 'Verificación fallida: {error}',
  'main.notify.headlessVerify.noFrameData': 'no hay datos de tramas en la imagen',
  'main.notify.headlessVerify.encrypted':
    'Esta imagen está cifrada. Ábrala en OPBS para verificarla con una frase de contraseña.',
  'main.notify.headlessVerify.unreadable': 'No se pudo leer la imagen: {error}',

  'main.notify.drill.fsValidationFailed': 'falló la validación del sistema de archivos',
  'main.notify.drill.restoreFailed': 'falló la restauración',

  'main.shell.fileType': '{product} Imagen de disco',
  'main.shell.openVerb': 'Examinar con OPBS',
  'main.shell.browseVerb': 'Examinar archivos con OPBS',
  'main.shell.mountVerb': 'Montar con OPBS',
  'main.shell.restoreVerb': 'Restaurar con OPBS',
  'main.shell.verifyVerb': 'Verificar con OPBS',
  'main.shell.unmountDriveVerb': 'Desmontar la unidad de imagen de OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'No hay ninguna imagen de OPBS montada en la unidad {drive}.'
};
