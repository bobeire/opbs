/**
 * Portuguese (Brazil) translation of the Electron main-process UI.
 *
 * Layered over the English base catalog: a missing key falls back to English.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { MessageKey } from './catalog';

export const pt: Partial<Record<MessageKey, string>> = {
  'main.menu.file': 'Arquivo',
  'main.menu.newBackup': 'Novo backup',
  'main.menu.restore': 'Restaurar',
  'main.menu.browseFiles': 'Navegar por arquivos',
  'main.menu.help': 'Ajuda',
  'main.menu.about': 'Sobre o OPBS',
  'main.menu.website': 'Site',
  'main.menu.checkForUpdates': 'Verificar atualizações',

  'main.quit.keepOpen': 'Manter o OPBS aberto',
  'main.quit.quitAnyway': 'Sair mesmo assim',
  'main.quit.title': 'Operação em andamento',
  'main.quit.message': 'Uma operação ainda está em execução.',
  'main.quit.detail':
    'Fechar o OPBS agora pode interrompê-la. Mantenha a janela aberta até terminar, ou saia mesmo assim.',

  'main.about.windowTitle': 'Sobre o OPBS',
  'main.about.version': 'Versão {version}',
  'main.about.description':
    'Ferramenta de imagem de disco e backup compatível com o Macrium&nbsp;Reflect, backups agendados, armazenamento em nuvem e navegação de imagens somente leitura.',
  'main.about.copyright': '© {year} RHITCS',

  'main.dialog.exportSettings': 'Exportar configurações do OPBS',
  'main.dialog.importSettings': 'Importar configurações do OPBS',
  'main.dialog.saveLog': 'Salvar log do OPBS',

  'main.notify.warningSuffix': ' com {count} aviso(s)',
  'main.notify.moreSuffix': ' (+{count} a mais)',
  'main.notify.unknownError': 'Erro desconhecido',

  'main.notify.backup.titleSuccess': 'Backup do OPBS concluído',
  'main.notify.backup.titleFailure': 'Falha no backup do OPBS',
  'main.notify.backup.bodySuccess': 'Backup concluído{warnings} — {bytes} gravados.',

  'main.notify.restore.titleSuccess': 'Restauração do OPBS concluída',
  'main.notify.restore.titleFailure': 'Falha na restauração do OPBS',
  'main.notify.restore.bodySuccess':
    'Restauração concluída{warnings} — {targets} destino(s), {bytes} gravados.',

  'main.dialog.saveVmDisk': 'Salvar disco de VM',
  'main.dialog.vmDiskFilter': 'Disco virtual (VHDX/VHD)',
  'main.notify.vmDisk.titleSuccess': 'Disco de VM do OPBS pronto',
  'main.notify.vmDisk.titleFailure': 'Falha na conversão do disco de VM do OPBS',
  'main.notify.vmDisk.bodySuccess': 'Disco de VM pronto{warnings} - {bytes} gravados em {path}.',

  'main.notify.clone.titleSuccess': 'Clonagem do OPBS concluída',
  'main.notify.clone.titleFailure': 'Falha na clonagem do OPBS',
  'main.notify.clone.bodySuccess': 'Clonagem concluída{warnings} — {targets} destino(s), {bytes} copiados.',

  'main.notify.fileBackup.titleSuccess': 'Backup de arquivos do OPBS concluído',
  'main.notify.fileBackup.titleSuccessDryRun': 'Simulação de backup de arquivos do OPBS concluída',
  'main.notify.fileBackup.titleFailure': 'Falha no backup de arquivos do OPBS',
  'main.notify.fileBackup.bodySuccess':
    'Backup de arquivos{dryRun} concluído{warnings} — {bytes} lidos, {files} arquivo(s).',
  'main.notify.fileBackup.dryRunSuffix': ' (simulação)',
  'main.notify.fileBackup.failureFallback': 'O backup de arquivos não foi concluído',

  'main.notify.fileRestore.titleSuccess': 'Restauração de arquivos do OPBS concluída',
  'main.notify.fileRestore.titleFailure': 'Falha na restauração de arquivos do OPBS',
  'main.notify.fileRestore.bodySuccess':
    'Restauração de arquivos concluída{warnings} — {count} arquivo(s) restaurados em {target}.',

  'main.notify.scheduled.titleSuccess': 'OPBS concluído',
  'main.notify.scheduled.titleFailure': 'OPBS falhou',
  'main.notify.scheduled.bodySuccess': '{name} terminou de gravar {mb} MB em {dir}',
  'main.notify.scheduled.bodyFailure': '{name} falhou: {error}',
  'main.notify.scheduled.retryingTitle': 'Nova tentativa do backup agendado do OPBS',
  'main.notify.scheduled.retryingBody':
    '{name} falhou e será repetido ({attempt}/{max}) em {minutes} min: {message}',

  'main.notify.verify.title': 'VERIFICAÇÃO do OPBS FALHOU',
  'main.notify.verify.body':
    '{count} imagem(ns) falharam na verificação em {dir}. A restauração pode ser impossível.',

  'main.notify.scrub.title': 'VERIFICAÇÃO DE DADOS do OPBS FALHOU',
  'main.notify.scrub.body':
    '{count} imagem(ns) continuam falhando na verificação de dados em {dir} após {repaired} reparo(s) de paridade. A restauração pode ser impossível.',

  'main.notify.migrateDrill.title': 'SIMULAÇÃO DE MIGRAÇÃO do OPBS FALHOU',
  'main.notify.migrateDrill.body': 'A simulação do plano de migração para {name} falhou: {error}',

  'main.notify.imageProtection.title': 'PROTEÇÃO DE IMAGENS do OPBS FALHOU',
  'main.notify.imageVerify.title': 'VERIFICAÇÃO DE IMAGENS do OPBS FALHOU',

  'main.notify.headlessVerify.title': 'Verificação do OPBS',
  'main.notify.headlessVerify.ok': 'Verificado: {blocks} bloco(s) verificados com sucesso.',
  'main.notify.headlessVerify.failedDetailed': 'Falha na verificação: {error}.',
  'main.notify.headlessVerify.failed': 'Falha na verificação: {error}',
  'main.notify.headlessVerify.noFrameData': 'sem dados de quadro na imagem',
  'main.notify.headlessVerify.encrypted':
    'Esta imagem é criptografada. Abra-a no OPBS para verificá-la com uma frase secreta.',
  'main.notify.headlessVerify.unreadable': 'Não foi possível ler a imagem: {error}',

  'main.notify.drill.fsValidationFailed': 'falha na validação do sistema de arquivos',
  'main.notify.drill.restoreFailed': 'falha na restauração',

  'main.shell.fileType': '{product} Imagem de disco',
  'main.shell.openVerb': 'Navegar com o OPBS',
  'main.shell.browseVerb': 'Navegar arquivos com o OPBS',
  'main.shell.mountVerb': 'Montar com o OPBS',
  'main.shell.restoreVerb': 'Restaurar com o OPBS',
  'main.shell.verifyVerb': 'Verificar com o OPBS',
  'main.shell.unmountDriveVerb': 'Desmontar a unidade de imagem do OPBS',

  'main.driveMenu.title': 'OPBS',
  'main.driveMenu.notMounted': 'Nenhuma imagem do OPBS está montada na unidade {drive}.'
};
