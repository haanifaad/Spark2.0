import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "Não foi possível iniciar o SPARK",
  "startup.failedBody":
    "{message}\n\nSeus dados locais não foram redefinidos nem sobrescritos. Consulte o guia de solução de problemas para ver as etapas de recuperação.",
  "startup.damagedDataBody":
    "Os dados do SPARK neste computador estão danificados, e o SPARK não consegue abri-los. Seus dados locais não foram redefinidos nem substituídos.\n\nNão exclua a pasta de dados do SPARK. Faça uma cópia dela antes de tentar novamente. Se o SPARK não abrir após várias tentativas, ele mostra uma janela de recuperação. Lá você pode exportar o diagnóstico e enviar o arquivo com seu relato.",
  "startup.archiveChangedTitle": "Arquivos do SPARK foram alterados",
  "startup.archiveChangedBody":
    "Outro programa alterou o arquivo app.asar do SPARK. O SPARK funciona agora, mas não vai abrir depois que você fechá-lo.\n\nPara reparar, instale o SPARK novamente. Seus dados locais são mantidos.",
  "startup.archiveChangedDownload": "Baixar SPARK",
  "startup.filesDamagedBody":
    "Alguns arquivos do SPARK estão danificados ou faltando.\n\nPara reparar, instale o SPARK novamente. Seus dados locais são mantidos.",
  "startup.newerDataUpdatingTitle": "Atualizando o SPARK",
  "startup.newerDataUpdatingBody":
    "Uma versão mais recente do SPARK salvou seus dados. O SPARK instala a versão mais recente e depois abre de novo.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.newerDataTitle": "Instale o SPARK mais recente",
  "startup.newerDataBody":
    "Uma versão mais recente do SPARK salvou seus dados, e esta versão ({version}) não consegue abri-los. Instale a versão mais recente para abrir seus dados.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.newerDataDownload": "Baixar SPARK",
  "startup.newerDataGuide": "Abrir guia",
  "startup.newerDataQuit": "Sair",
  "startup.newerDataLoopTitle": "A versão mais recente do SPARK não abriu",
  "startup.newerDataLoopBody":
    "Uma versão mais recente do SPARK salvou seus dados, e esta versão ({version}) não consegue abri-los. O SPARK {loopVersion} parou antes de abrir várias vezes seguidas, então ele não será instalado de novo.\n\nInstale uma versão mais recente que a {loopVersion} quando houver uma disponível. Para obter ajuda, abra o guia.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.newerDataReleases": "Ver versões",
  "startup.windowBlockedTitle": "O SPARK não conseguiu abrir a janela",
  "startup.windowBlockedBody":
    "Um software de segurança neste computador provavelmente parou a janela do SPARK. Instale a versão mais recente do SPARK e abra-o de novo. Se o SPARK ainda não abrir, adicione o SPARK.exe como aplicativo confiável no seu software de segurança. O Controle Inteligente de Aplicativos da Segurança do Windows não tem uma configuração para isso.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.windowBlockedUpdatingBody":
    "Um software de segurança neste computador provavelmente parou a janela do SPARK. O SPARK instala a versão mais recente e depois abre de novo.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.recoveryWindowTitle": "Recuperação do SPARK",
  "startup.recoveryTitle": "O SPARK não abriu",
  "startup.recoveryBody": {
    one: "O SPARK {version} parou antes de abrir, {count} vez seguida. Seus dados locais não foram redefinidos nem substituídos.",
    other:
      "O SPARK {version} parou antes de abrir, {count} vezes seguidas. Seus dados locais não foram redefinidos nem substituídos.",
  },
  "startup.recoveryHint":
    "Tente novamente ou instale a última versão que abriu. Para obter ajuda, exporte o diagnóstico e envie o arquivo com seu relato.",
  "startup.recoveryHintLatest":
    "O SPARK não encontrou uma versão anterior que consiga abrir seus dados. Tente novamente ou instale a versão mais recente. Para obter ajuda, exporte o diagnóstico e envie o arquivo com seu relato.",
  "startup.recoveryHintDamagedData":
    "Os dados do SPARK neste computador estão danificados. Outra versão do SPARK também não consegue abri-los. Não exclua a pasta de dados: abra-a e faça uma cópia. Depois exporte o diagnóstico e envie o arquivo com seu relato.",
  "startup.recoveryRetry": "Tentar de novo",
  "startup.recoveryPreviousVersion": "Baixar versão anterior",
  "startup.recoveryLatestVersion": "Baixar versão mais recente",
  "startup.recoveryExportDiagnostics": "Exportar diagnóstico",
  "startup.recoveryOpenDataFolder": "Abrir pasta de dados",
  "startup.recoveryQuit": "Sair",
  "startup.recoveryDiagnosticsSaved": "O arquivo de diagnóstico foi salvo.",
  "startup.recoveryActionFailed": "O SPARK não conseguiu fazer esta ação.",
  "startup.databaseCheckTitle": "Verificando o banco de dados",
  "startup.databaseCheckBody":
    "O SPARK verifica seus dados antes de abrir. Com um banco de dados grande, isso pode levar alguns minutos.",
} as const satisfies PartialTranslation<typeof source>;
