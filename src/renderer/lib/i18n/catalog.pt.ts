/**
 * Portuguese (Brazil) translation of the renderer UI.
 *
 * Layered over the English base catalog: every key missing here falls back to
 * English, so this file can grow area by area without ever blanking a label.
 * Keep `{name}` placeholders exactly as they are in `catalog.ts`.
 */
import type { PartialMessageCatalog } from './catalog';

export const pt: PartialMessageCatalog = {
  // App shell
  'app.tagline': 'Open Pickle Backup System',
  'app.loadingPage': 'Carregando…',
  'app.footer.advancedView': 'Visão avançada',
  'app.footer.checkForUpdates': 'Verificar atualizações',
  'app.recovery.interrupted.title': 'Uma restauração foi interrompida',
  'app.recovery.interrupted.targetDisk': 'disco {index}',
  'app.recovery.interrupted.targetFallback': 'seu destino',
  'app.recovery.interrupted.body':
    'Uma restauração de {image} para {target} foi iniciada, mas não terminou. Esse destino pode estar parcialmente gravado e pode não iniciar o Windows. Nada foi alterado agora — execute novamente a restauração na página Restaurar quando estiver pronto.',
  'app.recovery.interrupted.started': 'Iniciada {time}',
  'app.recovery.earlier.titlePrefix': 'Anterior: restauração pelo ambiente de recuperação ',
  'app.recovery.earlier.finished': 'concluída',
  'app.recovery.earlier.finishedOneWarning': 'concluída com 1 aviso',
  'app.recovery.earlier.finishedWarnings': 'concluída com {count} avisos',
  'app.recovery.earlier.failedTitle': 'Anterior: a restauração pelo ambiente de recuperação falhou',
  'app.recovery.history.when': 'Esta restauração foi executada {when} — antes desta sessão. ',
  'app.recovery.history.generic':
    'Este é um relatório de uma restauração anterior, não de algo executado agora. ',
  'app.recovery.logNote': ' Log completo: {path}.',
  'app.recovery.earlier.reportedMessages':
    'Estas são as mensagens relatadas pelo ambiente de recuperação:',
  'app.recovery.earlier.completed': 'Foi concluída com sucesso.',
  'app.recovery.earlier.didNotComplete': 'Não foi concluída',
  'app.recovery.earlier.exitCode': ' (código de saída {code})',
  'app.recovery.earlier.errorSuffix': ' {error}',
  'app.recovery.earlier.failureTail':
    ' Tente a restauração novamente ou execute-a a partir da mídia de recuperação.',

  // Navigation
  'nav.home': 'Início',
  'nav.dashboard': 'Painel',
  'nav.newBackup': 'Novo backup',
  'nav.filesAndFolders': 'Arquivos e pastas',
  'nav.fileBackups': 'Backups de arquivos',
  'nav.restore': 'Restaurar',
  'nav.migrate': 'Migrar',
  'nav.partitionCopy': 'Copiar partição',
  'nav.diskTools': 'Ferramentas de disco',
  'nav.repositories': 'Repositórios',
  'nav.schedules': 'Agendamentos',
  'nav.configBuilder': 'Gerador de configuração',
  'nav.browseFiles': 'Navegar por arquivos',
  'nav.recoveryMedia': 'Mídia de recuperação',
  'nav.volumeShadowCopy': 'Cópias de sombra',
  'nav.network': 'Rede',
  'nav.logs': 'Logs',
  'nav.settings': 'Configurações',
  'nav.running': 'Em execução',

  // Home
  'home.title': 'Início',
  'home.intro': 'Comece com um backup, restaure arquivos de uma imagem ou crie mídia de recuperação. Todo o resto continua disponível na visão avançada.',
  'home.dateUnavailable': 'data indisponível',
  'home.destinations.none': 'Ainda não há destinos de backup listados',
  'home.destinations.reachable': '{reachable} de {total} destino(s) acessível(is)',
  'home.card.backup.title': 'Fazer backup agora',
  'home.card.backup.body': 'Escolha o que capturar e onde armazenar a imagem.',
  'home.card.files.title': 'Backup de arquivos e pastas',
  'home.card.files.body': 'Mantenha versões datadas e criptografadas dos arquivos escolhidos em um repositório.',
  'home.card.restore.title': 'Restaurar arquivos',
  'home.card.restore.body': 'Escolha uma imagem e siga as etapas de restauração.',
  'home.card.browse.title': 'Navegar por uma imagem',
  'home.card.browse.body': 'Explore o conteúdo de uma imagem ou monte-a como unidade.',
  'home.card.media.title': 'Mídia de recuperação',
  'home.card.media.body': 'Crie mídia para restaurar fora do Windows.',
  'home.overview.title': 'Visão geral dos backups',
  'home.overview.checking': 'Verificando a lista de backups…',
  'home.overview.unavailable': 'A lista de backups não está disponível agora. Você ainda pode iniciar um backup ou uma restauração.',
  'home.overview.latest': 'Última imagem listada',
  'home.overview.destinations': 'Destinos',
  'home.overview.destinationsHint': 'Com base na verificação atual dos destinos.',
  'home.overview.none.before': 'Ainda não há backups listados. Comece com ',
  'home.overview.none.after': ' acima.',
  'home.modeNote.before': 'Precisa de agendamentos, ferramentas de disco ou outros controles? Use ',
  'home.modeNote.advanced': 'Visão avançada',
  'home.modeNote.after': ' na parte inferior da barra lateral.',

  // Logs
  'logs.title': 'Logs',
  'logs.refresh': 'Atualizar',
  'logs.back': 'Voltar',
  'logs.openFolder': 'Abrir pasta',
  'logs.saveLog': 'Salvar log',
  'logs.folder': 'Pasta de logs:',
  'logs.saved': 'Log salvo em {path}',
  'logs.error.save': 'Falha ao salvar o log',
  'logs.error.folder': 'Falha ao abrir a pasta de logs',
  'logs.error.list': 'Falha ao listar os logs',
  'logs.error.read': 'Falha ao ler o log',
  'logs.empty': 'Ainda não há arquivos de log',
  'logs.loading': 'Carregando…',
  'logs.selectFile': 'Selecione um arquivo de log',

  // Windows ADK prompt
  'adkPrompt.title': 'Windows ADK não encontrado',
  'adkPrompt.body': 'O OPBS usa o Windows ADK para criar mídia de recuperação, e ele ainda não está instalado neste PC.',
  'adkPrompt.installing.body': 'Baixando e instalando o ADK (Ferramentas de implantação + complemento WinPE). Confirme o aviso do UAC e aguarde — são cerca de um gigabyte de download e pode levar vários minutos.',
  'adkPrompt.error.install': 'A instalação do ADK falhou.',
  'adkPrompt.install': 'Instalar agora',
  'adkPrompt.dontShowAgain': 'Não mostrar novamente',
  'adkPrompt.later': 'Mais tarde',
  'adkPrompt.installing': 'Instalando…',
  'adkPrompt.retry': 'Tentar novamente',

  // Passphrase input
  'passphrase.aria': 'Frase secreta',
  'passphrase.hide': 'Ocultar frase secreta',
  'passphrase.show': 'Mostrar frase secreta',
  'passphrase.confirmPlaceholder': 'Digite novamente para confirmar',
  'passphrase.confirmAria': 'Confirmar frase secreta',
  'passphrase.status.incomplete': 'Digite novamente a frase secreta para confirmar.',
  'passphrase.status.match': 'As frases secretas coincidem.',
  'passphrase.status.mismatch': 'As frases secretas não coincidem.',

  // Splash screen
  'splash.status': 'Carregando discos e dados de backup…',

  // Toast host
  'toast.checking.title': 'Verificando atualizações…',
  'toast.checking.body': 'Contatando as versões do GitHub.',
  'toast.available.title': 'Atualização v{version} disponível',
  'toast.available.body': 'Baixando em segundo plano — você pode continuar trabalhando.',
  'toast.upToDate.title': 'Você está atualizado',
  'toast.upToDate.body': 'OPBS v{version} é a versão mais recente.',
  'toast.downloaded.title': 'Atualização pronta para instalar',
  'toast.downloaded.body': 'O OPBS v{version} foi baixado. Reinicie para aplicar ou clique aqui para instalar agora.',
  'toast.error.title': 'Falha na verificação de atualizações',
  'toast.error.body': 'Erro desconhecido'
};
