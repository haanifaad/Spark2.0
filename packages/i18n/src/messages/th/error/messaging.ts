import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/messaging";

export const messages = {
  "error.messaging.notConnected": "ยังไม่ได้เชื่อมต่อเวิร์กสเปซ Slack นี้",
  "error.messaging.unsupported": "คอมพิวเตอร์นี้ไม่สามารถเชื่อมต่อกับ Slack",
  "error.messaging.relayUnavailable":
    "SPARK ไม่สามารถรับเหตุการณ์ Slack บนคอมพิวเตอร์นี้ ลงชื่อเข้าใช้ ตั้งชื่อให้คอมพิวเตอร์นี้ แล้วลองอีกครั้ง",
  "error.messaging.discordNotConnected": "ยังไม่ได้เชื่อมต่อเซิร์ฟเวอร์ Discord นี้",
  "error.messaging.discordUnsupported": "คอมพิวเตอร์นี้ไม่สามารถเชื่อมต่อกับ Discord",
  "error.messaging.discordRelayUnavailable":
    "SPARK ไม่สามารถรับเหตุการณ์ Discord บนคอมพิวเตอร์นี้ ลงชื่อเข้าใช้ ตั้งชื่อให้คอมพิวเตอร์นี้ แล้วลองอีกครั้ง",
  "error.messaging.discordRolesUnsupported": "SPARK ยังไม่สามารถแสดงรายการบทบาท Discord ลองอีกครั้งภายหลัง",
  "error.messaging.telegramNotConnected": "ยังไม่ได้เชื่อมต่อแชท Telegram นี้",
  "error.messaging.telegramUnsupported": "คอมพิวเตอร์นี้ไม่สามารถเชื่อมต่อกับ Telegram",
  "error.messaging.telegramRelayUnavailable":
    "SPARK ไม่สามารถเข้าถึง Telegram บนคอมพิวเตอร์นี้ ลงชื่อเข้าใช้ ตั้งชื่อให้คอมพิวเตอร์นี้ แล้วลองอีกครั้ง",
  "error.messaging.telegramRelayUnreachable":
    "SPARK ไม่สามารถเชื่อมต่อกับบริการของตนจากคอมพิวเตอร์นี้ ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต VPN พร็อกซี หรือไฟร์วอลล์ แล้วลองอีกครั้ง",
  "error.messaging.telegramRelayCertificate":
    "SPARK ไม่สามารถสร้างการเชื่อมต่อที่ปลอดภัยกับบริการของตนจากคอมพิวเตอร์นี้ ซอฟต์แวร์ความปลอดภัยที่สแกนทราฟฟิก HTTPS หรือวันที่และเวลาที่ไม่ถูกต้องบนคอมพิวเตอร์นี้อาจเป็นสาเหตุ ตรวจสอบรายการเหล่านี้ แล้วลองอีกครั้ง",
  "error.messaging.telegramServiceUnavailable": "SPARK ไม่สามารถเชื่อมต่อ Telegram ในขณะนี้ ลองอีกครั้งภายหลัง",
  "error.messaging.whatsappNotConnected": "ยังไม่ได้เชื่อมต่อหมายเลข WhatsApp นี้",
  "error.messaging.whatsappUnsupported": "คอมพิวเตอร์นี้ไม่สามารถเชื่อมต่อกับ WhatsApp",
  "error.messaging.whatsappTooManySenders": "หมายเลข WhatsApp หนึ่งหมายเลขอนุญาตผู้ติดต่อและกลุ่มได้สูงสุด 200 รายการ",
  "error.messaging.whatsappNumberNotFound": "หมายเลขนี้ไม่มีบัญชี WhatsApp พิมพ์หมายเลขพร้อมรหัสประเทศ เช่น +44 7700 900123",
  "error.messaging.whatsappSenderNotFound": "ผู้ติดต่อหรือกลุ่มนี้ไม่อยู่ในรายการแล้ว",
  "error.messaging.whatsappRequestEnded": "คำขอนี้สิ้นสุดแล้ว ขอให้บุคคลนั้นเขียนมาอีกครั้งเพื่อรับรหัสใหม่",
  "error.messaging.memoryLimit": "เวิร์กสเปซที่เชื่อมต่อมีความจำได้สูงสุด {limit} รายการ ลบหนึ่งรายการก่อน",
} as const satisfies PartialTranslation<typeof source>;
