import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "SPARK no pudo iniciarse",
  "startup.failedBody":
    "{message}\n\nTus datos locales no se han restablecido ni sobrescrito. Consulta la guía de solución de problemas para recuperarlos.",
  "startup.damagedDataBody":
    "Los datos de SPARK en este ordenador están dañados y SPARK no puede abrirlos. Tus datos locales no se restablecieron ni se sobrescribieron.\n\nNo elimines la carpeta de datos de SPARK. Haz una copia antes de volver a intentarlo. Si SPARK no se abre después de varios intentos, muestra una ventana de recuperación. Allí puedes exportar el diagnóstico y enviar el archivo con tu informe.",
  "startup.archiveChangedTitle": "Se cambiaron archivos de SPARK",
  "startup.archiveChangedBody":
    "Otro programa cambió el archivo app.asar de SPARK. SPARK funciona ahora, pero no se abrirá después de cerrarlo.\n\nPara repararlo, vuelve a instalar SPARK. Tus datos locales se conservan.",
  "startup.archiveChangedDownload": "Descargar SPARK",
  "startup.filesDamagedBody":
    "Algunos archivos de SPARK están dañados o faltan.\n\nPara repararlo, vuelve a instalar SPARK. Tus datos locales se conservan.",
  "startup.newerDataUpdatingTitle": "Actualizando SPARK",
  "startup.newerDataUpdatingBody":
    "Una versión más reciente de SPARK guardó tus datos. SPARK instala la última versión y luego se abre de nuevo.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataTitle": "Instala la última versión de SPARK",
  "startup.newerDataBody":
    "Una versión más reciente de SPARK guardó tus datos y esta versión ({version}) no puede abrirlos. Instala la última versión para abrir tus datos.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataDownload": "Descargar SPARK",
  "startup.newerDataGuide": "Abrir guía",
  "startup.newerDataQuit": "Salir",
  "startup.newerDataLoopTitle": "La última versión de SPARK no se abrió",
  "startup.newerDataLoopBody":
    "Una versión más reciente de SPARK guardó tus datos y esta versión ({version}) no puede abrirlos. SPARK {loopVersion} se detuvo antes de abrirse varias veces seguidas, así que no se vuelve a instalar.\n\nInstala una versión más reciente que {loopVersion} cuando esté disponible. Para obtener ayuda, abre la guía.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataReleases": "Ver versiones",
  "startup.windowBlockedTitle": "SPARK no pudo abrir su ventana",
  "startup.windowBlockedBody":
    "Es probable que el software de seguridad de este ordenador haya detenido la ventana de SPARK. Instala la última versión de SPARK y vuelve a iniciarlo. Si SPARK sigue sin abrirse, añade SPARK.exe como aplicación de confianza en tu software de seguridad. El Control inteligente de aplicaciones de Seguridad de Windows no tiene un ajuste para esto.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.windowBlockedUpdatingBody":
    "Es probable que el software de seguridad de este ordenador haya detenido la ventana de SPARK. SPARK instala la última versión y luego se abre de nuevo.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.recoveryWindowTitle": "Recuperación de SPARK",
  "startup.recoveryTitle": "SPARK no se abrió",
  "startup.recoveryBody": {
    one: "SPARK {version} se detuvo antes de abrirse, {count} vez seguida. Tus datos locales no se restablecieron ni se sobrescribieron.",
    other:
      "SPARK {version} se detuvo antes de abrirse, {count} veces seguidas. Tus datos locales no se restablecieron ni se sobrescribieron.",
  },
  "startup.recoveryHint":
    "Vuelve a intentarlo o instala la última versión que se abrió. Para obtener ayuda, exporta el diagnóstico y envía el archivo con tu informe.",
  "startup.recoveryHintLatest":
    "SPARK no encontró una versión anterior que pueda abrir tus datos. Vuelve a intentarlo o instala la última versión. Para obtener ayuda, exporta el diagnóstico y envía el archivo con tu informe.",
  "startup.recoveryHintDamagedData":
    "Los datos de SPARK en este ordenador están dañados. Otra versión de SPARK tampoco puede abrirlos. No elimines la carpeta de datos: ábrela y haz una copia. Después exporta el diagnóstico y envía el archivo con tu informe.",
  "startup.recoveryRetry": "Reintentar",
  "startup.recoveryPreviousVersion": "Descargar versión anterior",
  "startup.recoveryLatestVersion": "Descargar última versión",
  "startup.recoveryExportDiagnostics": "Exportar diagnóstico",
  "startup.recoveryOpenDataFolder": "Abrir carpeta de datos",
  "startup.recoveryQuit": "Salir",
  "startup.recoveryDiagnosticsSaved": "El archivo de diagnóstico se guardó.",
  "startup.recoveryActionFailed": "SPARK no pudo realizar esta acción.",
  "startup.databaseCheckTitle": "Comprobando la base de datos",
  "startup.databaseCheckBody":
    "SPARK comprueba tus datos antes de abrirse. Con una base de datos grande, esto puede tardar unos minutos.",
} as const satisfies PartialTranslation<typeof source>;
