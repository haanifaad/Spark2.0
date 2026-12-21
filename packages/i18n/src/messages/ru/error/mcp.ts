import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.redirectByName": "К этому адресу нельзя обратиться по имени.",
  "error.mcp.redirectNotSignIn": "Этот адрес не относится к входу.",
  "error.mcp.redirectRefused": "Вход отклонён. Вернитесь в SPARK и попробуйте ещё раз.",
  "error.mcp.redirectNoSignIn": "Этот вход больше не активен. Вернитесь в SPARK и начните вход заново.",
  "error.mcp.redirectNotWaiting":
    "SPARK на этом компьютере не ждёт этот вход. Если вы начали его в веб-приложении SPARK, в приложении на телефоне или на другом компьютере, скопируйте полный адрес этой страницы из адресной строки и вставьте его там в окне входа. Если вы начали его на этом компьютере, вернитесь в SPARK и начните вход заново.",
  "error.mcp.redirectSignedIn": "SPARK выполнил вход. Это окно можно закрыть.",
  "error.mcp.redirectNotSaved": "Вход не завершён. Вернитесь в SPARK, чтобы узнать причину.",
  "error.mcp.signInFileUnreadable": "Файл входа MCP нельзя прочитать.",
  "error.mcp.signInFileTooLarge": "Файл входа MCP слишком велик.",
  "error.mcp.unsupported": "Этот сервер не поддерживает MCP-серверы.",
  "error.mcp.signInOnHost": "Войти в сервер MCP можно только в SPARK на компьютере-хосте.",
  "error.mcp.signInPageOnServer":
    "Эта страница входа открывается только на сервере. Попросите владельца или администратора сервера выполнить вход.",
  "error.mcp.signInPageOnServerSwitch":
    "Эта страница входа открывается только на сервере. Переключитесь на этот сервер, затем снова выберите «Войти».",
  "error.mcp.signInAppUnsupported": "Этот сервер не поддерживает приложения входа. Обновите SPARK на хосте.",
  "error.mcp.redirectRelayed": "SPARK отправил вход на сервер. Это окно можно закрыть.",
  "error.mcp.relayEnded": "Этот вход завершён. Начните его снова.",
  "error.mcp.signInLinkNotReady": "Страница входа ещё не открыта. Повторите попытку через несколько секунд.",
  "error.mcp.relayNoState":
    "Страница входа сервера не защищает свой обратный адрес, поэтому SPARK не открывает её на этом компьютере.",
  "error.mcp.relayAddressInvalid":
    "Это не тот адрес, которым завершается этот вход. Скопируйте полный адрес из браузера.",
} as const satisfies PartialTranslation<typeof source>;
