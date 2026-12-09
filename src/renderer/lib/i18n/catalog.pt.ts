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
  'toast.error.body': 'Erro desconhecido',

  // Settings
  'settings.title': 'Configurações',
  'settings.appearance': 'Aparência',
  'settings.theme.system': 'Igual ao Windows',
  'settings.theme.light': 'Claro',
  'settings.theme.dark': 'Escuro',
  'settings.interfaceView': 'Visão da interface',
  'settings.interfaceView.help':
    'Avançada é a visão completa atual. Padrão mostra uma página inicial e uma barra lateral mais curtas. Escolha uma visão e use Salvar configurações para aplicá-la.',
  'settings.interfaceView.advanced': 'Avançada',
  'settings.interfaceView.standard': 'Padrão',
  'settings.language': 'Idioma',
  'settings.language.system': 'Padrão do sistema',
  'settings.language.english': 'Inglês',
  'settings.language.german': 'Alemão',
  'settings.language.spanish': 'Espanhol',
  'settings.language.chineseSimplified': 'Chinês (simplificado)',
  'settings.language.french': 'Francês',
  'settings.language.portuguese': 'Português (Brasil)',
  'settings.language.help':
    'Idiomas adicionais aparecem aqui quando há traduções disponíveis. O que não estiver traduzido é exibido em inglês.',

  'settings.common.browse': 'Procurar',
  'settings.common.when': 'Quando executar:',
  'settings.common.backupDirectory': 'Pasta de backup:',
  'settings.common.selectFolder': 'Selecionar uma pasta...',
  'settings.common.testing': 'Testando…',
  'settings.common.testConnection': 'Testar conexão',
  'settings.common.connectionFailed': 'Falha na conexão: {error}',
  'settings.common.connectionFailedBare': 'Falha na conexão',
  'settings.common.host': 'Host:',
  'settings.common.hostPlaceholder': 'backup.example.com',
  'settings.common.port': 'Porta:',
  'settings.common.username': 'Nome de usuário:',
  'settings.common.password': 'Senha:',
  'settings.common.remotePath': 'Caminho remoto padrão:',
  'settings.common.remotePathPlaceholder': 'opbs',
  'settings.common.newestImage': 'Imagem mais recente',
  'settings.common.allImages': 'Todas as imagens',
  'settings.common.unknown': 'desconhecido',
  'settings.common.notifyDrillFailure': 'Notificar quando um teste falhar',
  'settings.common.imagePassphrase': 'Frase secreta da imagem (deixe vazio se as imagens não forem criptografadas):',

  'settings.backupDefaults.title': 'Padrões de backup',
  'settings.backupDefaults.compression': 'Nível de compressão padrão:',
  'settings.backupDefaults.compression.none': 'Nenhuma',
  'settings.backupDefaults.compression.fast': 'Rápida',
  'settings.backupDefaults.compression.balanced': 'Equilibrada',
  'settings.backupDefaults.compression.best': 'Melhor',
  'settings.backupDefaults.compression.maximum': 'Máxima',
  'settings.backupDefaults.jobPriority': 'Prioridade de tarefas de disco:',
  'settings.backupDefaults.jobPriority.normal': 'Normal — prioridade padrão',
  'settings.backupDefaults.jobPriority.belowNormal': 'Abaixo do normal — mantém o PC responsivo',
  'settings.backupDefaults.jobPriority.idle': 'Ociosa — usar apenas CPU ociosa',
  'settings.backupDefaults.jobPriority.help':
    'Reduz a prioridade de CPU das tarefas de backup, restauração, clonagem e teste de disco enquanto são executadas. Elas podem demorar mais quando outros aplicativos estão ocupados; não altera os dados gravados ou salvos.',
  'settings.backupDefaults.verify': 'Ativar verificação por padrão',
  'settings.backupDefaults.location': 'Local de backup padrão:',

  'settings.logging.title': 'Registro em log',
  'settings.logging.level': 'Nível de log:',
  'settings.logging.debug': 'Depuração',
  'settings.logging.info': 'Informação',
  'settings.logging.warn': 'Aviso',
  'settings.logging.error': 'Erro',

  'settings.retention.title': 'Retenção',
  'settings.retention.autoCleanup': 'Ativar limpeza automática de backups antigos',
  'settings.retention.keepDays': 'Manter backups por (dias):',
  'settings.retention.keepFull': 'Cadeias completas a manter:',
  'settings.retention.keepDeltas': 'Deltas finais por cadeia:',

  'settings.compaction.title': 'Compactação de cadeias',
  'settings.compaction.afterBackup': 'Compactar automaticamente após o backup (deltas, 0 = desativado):',
  'settings.compaction.help':
    'Quando um backup agendado deixa uma cadeia com pelo menos essa quantidade de deltas, ela é achatada em uma única imagem verificada antes da retenção ser executada. Os membros antigos da cadeia são removidos depois que a nova imagem está no lugar. 0 desativa a compactação automática.',

  'settings.elevation.title': 'Elevação para backups',
  'settings.elevation.help':
    'Backups precisam de acesso bruto ao disco e do VSS, o que exige elevação. Registre a tarefa Helper do OPBS uma vez: depois disso, backups e backups agendados são executados com elevação, sem aviso de UAC.',
  'settings.elevation.registered': 'A tarefa Helper do OPBS está registrada. Os backups são executados sem avisos de UAC.',
  'settings.elevation.notRegistered':
    'Não registrada — cada backup gera um aviso de UAC. Backups agendados às 2h da manhã falharão se ninguém estiver no computador.',
  'settings.elevation.registering': 'Registrando...',
  'settings.elevation.register': 'Registrar tarefa Helper (UAC única vez)',
  'settings.elevation.registrationFailed': 'Falha no registro',

  'settings.verification.title': 'Verificação agendada',
  'settings.verification.help':
    'Verifica imagens conforme um agendamento enquanto o aplicativo está aberto (sem necessidade de elevação). Para verificações ou backups sem interface sempre ativos, registre uma tarefa do Agendador de Tarefas do Windows pela CLI.',
  'settings.verification.enable': 'Ativar verificação agendada',
  'settings.verification.images': 'Imagens a verificar:',
  'settings.verification.notifyFailure': 'Notificar em caso de falha na verificação',

  'settings.drill.title': 'Testes de restauração agendados',
  'settings.drill.helpBefore':
    'Restaura periodicamente o backup não criptografado mais recente de uma pasta em um disco de teste, lê-o de volta do disco e valida os sistemas de arquivos. Isso comprova de ponta a ponta que “as restaurações funcionam” — a restauração é justamente a parte que você só descobre no pior momento. ',
  'settings.drill.helpStrong': 'Destrutivo:',
  'settings.drill.helpAfter':
    ' o disco de destino é sobrescrito, então dedique um disco de teste cujo conteúdo você possa perder.',
  'settings.drill.enable': 'Ativar testes de restauração agendados',
  'settings.drill.directoryPlaceholder':
    'Selecione a pasta com a imagem a testar...',
  'settings.drill.passphrasePlaceholder':
    'Permite testar imagens criptografadas',
  'settings.drill.passphraseAria': 'Frase secreta da imagem para os testes agendados',
  'settings.drill.target': 'Disco de destino (de teste) — será sobrescrito:',
  'settings.drill.diskOption': 'Disco {index} — {model} ({size})',
  'settings.drill.verifyBeforeWrite': 'Verificar a cadeia antes de gravar',

  'settings.migrateDrill.title': 'Testes de migração agendados',
  'settings.migrateDrill.helpBefore':
    'Cria periodicamente um plano de migração simulado (',
  'settings.migrateDrill.helpMid':
    ' — o mesmo que o assistente de migração executa) a partir da imagem de backup mais recente de uma pasta, para o perfil indicado abaixo. ',
  'settings.migrateDrill.helpStrong': 'Somente leitura:',
  'settings.migrateDrill.helpAfter':
    ' nada é gravado — o teste apenas comprova que a imagem ainda gera um plano completo e sem recusas, enquanto ainda é um backup do qual você poderia migrar.',
  'settings.migrateDrill.enable': 'Ativar testes de migração agendados',
  'settings.migrateDrill.profile': 'Perfil para o plano:',
  'settings.migrateDrill.profilePlaceholder':
    'ex.: rober (um usuário em Users/ na imagem)',
  'settings.migrateDrill.passphrasePlaceholder':
    'Permite planejar sobre imagens criptografadas',
  'settings.migrateDrill.passphraseAria':
    'Frase secreta da imagem para os testes de migração',
  'settings.migrateDrill.lastPassed': 'Último teste: APROVADO — {at}',
  'settings.migrateDrill.lastFailed': 'Último teste: REPROVADO — {at}',
  'settings.migrateDrill.none': 'Ainda não há testes de migração registrados.',
  'settings.migrateDrill.plannedFiles': ' — {count} arquivo(s) planejado(s)',
  'settings.migrateDrill.error': ' — {error}',

  'settings.scrub.title': 'Verificação de dados agendada',
  'settings.scrub.helpBefore':
    'Autorrecuperação contra degradação de bits: relê cada bloco de cada imagem conforme um agendamento e reconstrói blocos corrompidos a partir do arquivo de paridade XOR (',
  'settings.scrub.helpAfter':
    ') gravado automaticamente após cada backup. Um bloco é reparado — não apenas reportado — sempre que a paridade existe.',
  'settings.scrub.enable': 'Ativar verificação de dados agendada',
  'settings.scrub.folderPlaceholder':
    'Selecione a pasta com imagens a verificar...',
  'settings.scrub.scope': 'Escopo:',
  'settings.scrub.scopeAll': 'Todas as imagens',
  'settings.scrub.scopeNewest': 'Somente a imagem mais recente',
  'settings.scrub.repair':
    'Reparar blocos corrompidos com a paridade quando disponível',
  'settings.scrub.notifyFailure':
    'Notificar quando a verificação ainda reportar falhas',

  'settings.imageProtection.title': 'Proteção de imagens',
  'settings.imageProtection.helpBefore':
    'Monitoramento opcional de um repositório OPBS (não uma pasta de backup comum). Uma sentinela rápida e somente leitura verifica o diário assinado e os metadados dos arquivos na inicialização e em intervalos; uma verificação completa agendada ',
  'settings.imageProtection.helpAfter':
    ' lê as imagens e calcula seus hashes. Nada aqui repara, desbloqueia, expurga ou exclui.',
  'settings.imageProtection.enable': 'Ativar proteção de imagens',
  'settings.imageProtection.repoDir': 'Pasta do repositório:',
  'settings.imageProtection.repoPlaceholder':
    'Selecione o repositório OPBS a monitorar...',
  'settings.imageProtection.interval':
    'Intervalo da verificação rápida (minutos, 5–1440):',
  'settings.imageProtection.cron': 'Cron da verificação completa:',
  'settings.imageProtection.cronPlaceholder': '0 3 * * * (diariamente às 03:00)',
  'settings.imageProtection.passphrase':
    'Frase secreta do repositório (apenas para repositórios com frase secreta):',
  'settings.imageProtection.passphraseAria':
    'Frase secreta do repositório de proteção de imagens',
  'settings.imageProtection.notifyFailure':
    'Notificar se uma verificação falhar (usa as configurações de notificação)',
  'settings.imageProtection.checking': 'Verificando…',
  'settings.imageProtection.checkNow': 'Verificar agora (rápido)',
  'settings.imageProtection.checkOk':
    'Última verificação OK — {files} arquivo(s) verificado(s), sequência do diário {seq}.',
  'settings.imageProtection.checkOkBaseline':
    'Última verificação OK — {files} arquivo(s) verificado(s), sequência do diário {seq} (linha de base atualizada).',
  'settings.imageProtection.checkFailed':
    'Última verificação FALHOU — {count} problema(s).',
  'settings.imageProtection.problem': '[{kind}] {detail}',

  'settings.s3.title': 'Nuvem (S3)',
  'settings.s3.helpBefore': 'Credenciais para backup em destinos ',
  'settings.s3.helpMid':
    '. A URI de destino no assistente de backup ainda determina qual bucket e prefixo são gravados; o perfil aqui fornece as chaves de acesso, a região e o endpoint. Qualquer variável de ambiente ',
  'settings.s3.helpAfter': ' tem prioridade quando definida.',
  'settings.s3.region': 'Região:',
  'settings.s3.regionPlaceholder': 'us-east-1',
  'settings.s3.endpoint': 'Endpoint (opcional, personalizado/compatível com S3):',
  'settings.s3.endpointPlaceholder': 'https://minio.local',
  'settings.s3.bucket': 'Bucket padrão:',
  'settings.s3.bucketPlaceholder': 'my-backups',
  'settings.s3.prefix': 'Prefixo padrão:',
  'settings.s3.prefixPlaceholder': 'opbs/',
  'settings.s3.accessKey': 'ID da chave de acesso:',
  'settings.s3.accessKeyAria': 'ID da chave de acesso S3',
  'settings.s3.secretKey': 'Chave de acesso secreta:',
  'settings.s3.secretKeyAria': 'Chave de acesso secreta S3',
  'settings.s3.forcePathStyle':
    'Forçar solicitações de estilo de caminho (MinIO e a maioria dos endpoints compatíveis com S3)',
  'settings.s3.objectLock': 'Modo Object Lock (WORM):',
  'settings.s3.objectLockOff': 'Desativado',
  'settings.s3.objectLockGovernance':
    'GOVERNANCE (administradores podem ignorar)',
  'settings.s3.objectLockCompliance':
    'COMPLIANCE (não pode ser encurtado)',
  'settings.s3.retention': 'Retenção do bloqueio (dias):',
  'settings.s3.hintBefore': 'Quando definido, cada objeto enviado para um destino ',
  'settings.s3.hintMid':
    ' (imagens, arquivos auxiliares, envios manuais de cadeias) carrega cabeçalhos de retenção do S3 Object Lock e fica impossível de excluir ou modificar no S3 durante o período de retenção — ',
  'settings.s3.hintStrong': 'WORM de verdade',
  'settings.s3.hintAfter':
    ', mesmo contra um administrador local. O bucket deve ter o Object Lock ativado (com ou sem retenção padrão); caso contrário, o envio falha com um erro do S3.',
  'settings.cloud.connectedKeys':
    'Conectado — {count} chave(s) listada(s) no local padrão.',
  'settings.cloud.connectedFiles':
    'Conectado — {count} arquivo(s) listado(s) no local padrão.',

  'settings.sftp.title': 'Nuvem (SFTP)',
  'settings.sftp.helpBefore': 'Credenciais para backup em destinos ',
  'settings.sftp.helpMid':
    '. A URI de destino no assistente de backup ainda determina o host e a pasta; o perfil aqui fornece credenciais e um caminho alternativo. Qualquer variável de ambiente ',
  'settings.sftp.helpAfter':
    ' tem prioridade quando definida. A chave privada pode ser o caminho de um arquivo PEM.',
  'settings.sftp.privateKey': 'Chave privada (caminho do arquivo PEM):',
  'settings.sftp.privateKeyPlaceholder': 'C:\\\\keys\\\\backup_ed25519',
  'settings.sftp.passwordAria': 'Senha do SFTP',

  'settings.ftp.title': 'Nuvem (FTP/FTPS)',
  'settings.ftp.helpBefore': 'Credenciais para backup em destinos ',
  'settings.ftp.helpMid1':
    '. A URI de destino no assistente de backup ainda determina o host e a pasta; o perfil aqui fornece credenciais, um caminho alternativo e o modo TLS. ',
  'settings.ftp.helpMid2':
    ' tem prioridade sobre as variáveis de ambiente quando definida. FTP simples transmite credenciais e nomes de arquivos em texto claro — prefira ',
  'settings.ftp.helpMid3': ' (',
  'settings.ftp.helpAfter':
    ') a menos que o servidor só aceite protocolos antigos. As imagens em si permanecem criptografadas com AES-256-GCM de qualquer forma.',
  'settings.ftp.security': 'Segurança da conexão:',
  'settings.ftp.helpStrong': 'TLS explícito',
  'settings.ftp.secureExplicit': 'TLS explícito (ftps://, recomendado)',
  'settings.ftp.secureImplicit': 'TLS implícito (porta 990)',
  'settings.ftp.securePlain': 'FTP simples (não criptografado)',
  'settings.ftp.passwordAria': 'Senha do FTP',

  'settings.notifications.title': 'Notificações',
  'settings.notifications.enable': 'Ativar notificações',
  'settings.notifications.failure': 'Notificar em caso de falha',
  'settings.notifications.success': 'Notificar em caso de sucesso',
  'settings.notifications.webhook': 'URL do webhook (opcional):',
  'settings.notifications.webhookPlaceholder': 'https://example.com/hook',
  'settings.notifications.email.enable': 'Enviar notificações por e-mail',
  'settings.notifications.email.help':
    'O e-mail usa as mesmas opções de sucesso/falha que as notificações da área de trabalho e o webhook.',
  'settings.notifications.email.host': 'Servidor SMTP:',
  'settings.notifications.email.port': 'Porta SMTP:',
  'settings.notifications.email.secure': 'Usar TLS implícito (normalmente porta 465)',
  'settings.notifications.email.secureHint':
    'Deixe desativado para STARTTLS (normalmente porta 587). Ative se o seu provedor exigir uma conexão TLS desde o início.',
  'settings.notifications.email.username': 'Usuário SMTP (opcional):',
  'settings.notifications.email.password': 'Senha SMTP:',
  'settings.notifications.email.from': 'Endereço do remetente:',
  'settings.notifications.email.to': 'Endereço do destinatário:',
  'settings.notifications.email.test': 'Enviar e-mail de teste',
  'settings.notifications.email.testOk': 'E-mail de teste enviado. Verifique a caixa de entrada.',

  'settings.errorReporting.title': 'Relatórios de erro',
  'settings.errorReporting.help':
    'Participe voluntariamente enviando relatórios anônimos de falhas e erros. Caminhos de arquivos locais são removidos dos rastreamentos de pilha antes de qualquer coisa sair deste computador.',
  'settings.errorReporting.enable': 'Enviar relatórios de erro anônimos',
  'settings.errorReporting.endpoint': 'URL do endpoint de relatórios de erro:',
  'settings.errorReporting.endpointPlaceholder':
    'https://your-server.example.com/report',
  'settings.errorReporting.hint':
    'Os relatórios são agrupados e enviados como JSON. Deixe vazio para registrar erros apenas localmente.',

  'settings.fileAssociations.title': 'Associações de arquivos',
  'settings.fileAssociations.help':
    'Registra o OPBS como manipulador do Windows para imagens de backup .opbs. Isso ativa o menu de contexto (navegar, montar, restaurar, verificar) e a abertura com duplo clique. As alterações se aplicam imediatamente e persistem entre atualizações.',
  'settings.fileAssociations.enable': 'Associar imagens .opbs ao OPBS',

  'settings.startup.title': 'Inicialização',
  'settings.startup.adkPrompt': 'Mostrar o aviso do Windows ADK na inicialização',
  'settings.startup.adkHelp':
    'O aviso do Windows ADK oferece instalar o ADK necessário para criar mídia de recuperação. Se você apenas faz backups, navega e restaura imagens, pode desativar o aviso aqui.',
  'settings.startup.checkUpdates': 'Verificar atualizações na inicialização',
  'settings.startup.checkUpdatesHelp':
    'Quando ativado, o OPBS verifica discretamente novas versões ao iniciar e baixa uma em segundo plano para instalar ao sair. Quando desativado, o OPBS nunca acessa o GitHub por conta própria — sem verificação na inicialização e sem aviso de erro se um firewall bloquear. O botão “Verificar atualizações” sempre funciona. Tem efeito na próxima inicialização.',

  'settings.settingsBackup.title': 'Backup das configurações',
  'settings.settingsBackup.help':
    'Exporte suas configurações e backups agendados para um arquivo JSON, ou restaure-os a partir de uma exportação anterior.',
  'settings.settingsBackup.export': 'Exportar configurações',
  'settings.settingsBackup.import': 'Importar configurações',
  'settings.settingsBackup.exported': 'Exportado para {path}',
  'settings.settingsBackup.exportFailed': 'Falha na exportação',
  'settings.settingsBackup.imported': 'Configurações importadas.',
  'settings.settingsBackup.importFailed': 'Falha na importação',

  'settings.save': 'Salvar configurações'
};
