import { defineMessages } from "../../../message";

export const messages = defineMessages("status.host", {
  "status.host.registered": "Registered this SPARK for WebRTC access.",
  "status.host.keyRotated": "Server key changed. Paired devices stay paired.",
  "status.host.identityUpdated": "Server identity updated.",
  "status.host.starting": "Starting the WebRTC host…",
  "status.host.ready": "This SPARK is ready for WebRTC connections.",
  "status.host.readyEmailSubject": "Your SPARK server is ready",
  "status.host.readyEmailTitle": "Your server is ready",
  "status.host.readyEmailInstructions":
    "Sign in to SPARK with this email address. Then select {name} from your server list.",
  "status.host.readyEmailOpen": "Go to SPARK",
  "status.host.readyEmailHelp": "Need help? Reply to this email.",
  "status.host.readyEmailFooter": "You received this email because you ordered a custom server.",
  "status.host.signalLost": "Other devices cannot reach this SPARK now. It connects again.",
  "status.host.stopping": "Making this SPARK private…",
  "status.host.private": "This SPARK is private.",
  "status.host.removed": "This SPARK was removed from your account. Publish it again to share it.",
});
