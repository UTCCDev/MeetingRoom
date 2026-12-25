import { existsSync } from "fs";
import path from "path";
import nodemailer from "nodemailer";
import { EmailContent, LOGO_CID, emailDate, emailTime, renderEmail } from "@/lib/email-template";

const smtp = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: parseInt(process.env.EMAIL_PORT || "587"),
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
});

// The sample env values count as "email not set up" instead of failing every
// send with 535 BadCredentials.
const PLACEHOLDER_USERS = ["your-email@gmail.com"];
export const emailConfigured =
  !!process.env.EMAIL_HOST &&
  !!process.env.EMAIL_USER &&
  !!process.env.EMAIL_PASSWORD &&
  !PLACEHOLDER_USERS.includes(process.env.EMAIL_USER.trim().toLowerCase());

if (!emailConfigured) {
  console.warn("[email] EMAIL_HOST/EMAIL_USER/EMAIL_PASSWORD are missing or still sample values; no email will be sent. Set them in .env.development.local (local) or the server's environment.");
}

// Attached rather than linked: it shows without "load images" and works from localhost.
const LOGO_PATH = path.join(process.cwd(), "public", "brand", "email-logo.png");

/** A bare EMAIL_FROM address gets a sender name; "Name <address>" is used as is. */
function sender() {
  const from = process.env.EMAIL_FROM || process.env.EMAIL_USER || "";
  return from.includes("<") ? from : { name: "ระบบจองห้องประชุม UTCC", address: from };
}

async function send(to: string | string[], subject: string, content: EmailContent) {
  if (!emailConfigured) return;
  const hasLogo = existsSync(LOGO_PATH);
  await smtp.sendMail({
    from: sender(),
    to,
    subject,
    ...renderEmail(content, hasLogo),
    attachments: hasLogo ? [{ filename: "utcc-meetingroom.png", path: LOGO_PATH, cid: LOGO_CID, contentDisposition: "inline" }] : [],
  });
}

/** A button to a page of this site; none when NEXTAUTH_URL is unset, since the link would be broken. */
function siteButton(text: string, page: string): EmailContent["button"] {
  const base = (process.env.NEXTAUTH_URL || "").replace(/\/$/, "");
  return base ? { text, url: `${base}${page}` } : undefined;
}

export const sendBookingNotification = async (
  to: string | string[],
  bookingTitle: string,
  status: "APPROVED" | "REJECTED",
  roomName: string,
  startTime: Date,
  rejectionReason?: string
) => {
  const approved = status === "APPROVED";
  const rows: [string, string][] = [
    ["หัวข้อ", bookingTitle],
    ["ห้อง", roomName],
    ["วันที่", emailDate(startTime)],
    ["เวลาเริ่ม", emailTime(startTime)],
  ];
  if (rejectionReason) rows.push(["เหตุผล", rejectionReason]);

  try {
    await send(to, approved ? "การจองห้องประชุมของคุณได้รับการอนุมัติ" : "การจองห้องประชุมของคุณไม่ได้รับการอนุมัติ", {
      badge: approved ? { text: "อนุมัติแล้ว", tone: "success" } : { text: "ไม่อนุมัติ", tone: "error" },
      title: approved ? "การจองของคุณได้รับการอนุมัติ" : "การจองของคุณไม่ได้รับการอนุมัติ",
      intro: approved ? "คุณใช้ห้องได้ตามวันและเวลาด้านล่าง" : "คุณสามารถเลือกห้องหรือเวลาอื่นแล้วส่งคำขอใหม่ได้",
      rows,
      button: siteButton("ดูการจองของฉัน", "/my-bookings"),
    });
  } catch (error) {
    console.error("Error sending email:", error);
    throw error;
  }
};

/** Tells a room admin a new request is waiting, with a button to the approval page. */
export const sendApprovalRequest = async (
  to: string | string[],
  booking: { title: string; attendees: number; startTime: Date; endTime: Date },
  roomName: string,
  requesterName: string,
  place?: { code?: string | null; location?: string }
) => {
  const roomFull = place?.code ? `${roomName} (${place.code})` : roomName;
  await send(to, `คำขอจองห้อง ${roomFull} รอการอนุมัติ`, {
    badge: { text: "รอการอนุมัติ", tone: "warning" },
    title: "มีคำขอจองห้องรอการอนุมัติ",
    intro: `${requesterName} ส่งคำขอจองห้องที่คุณดูแลหรือมีสิทธิ์อนุมัติ`,
    rows: [
      ["หัวข้อ", booking.title],
      ["ห้อง", roomFull],
      ["สถานที่", place?.location || "-"],
      ["วันที่", emailDate(booking.startTime)],
      ["เวลา", emailTime(booking.startTime, booking.endTime)],
      ["ผู้เข้าร่วม", `${booking.attendees} คน`],
      ["ผู้ขอ", requesterName],
    ],
    button: siteButton("ตรวจสอบและอนุมัติ", "/admin/pending-approvals"),
  });
};

/** Confirms to booker and beneficiary that a booking was cancelled, and by whom. */
export const sendBookingCancelled = async (
  to: string[],
  booking: { title: string; startTime: Date; endTime: Date },
  roomName: string,
  cancelledBy: string
) => {
  if (!to.length) return;
  await send(to, `การจอง "${booking.title}" ถูกยกเลิกแล้ว`, {
    badge: { text: "ยกเลิกแล้ว", tone: "error" },
    title: "การจองถูกยกเลิกแล้ว",
    intro: "การจองด้านล่างถูกยกเลิก หากยังต้องการใช้ห้อง กรุณาจองใหม่",
    rows: [
      ["หัวข้อ", booking.title],
      ["ห้อง", roomName],
      ["วันที่", emailDate(booking.startTime)],
      ["เวลา", emailTime(booking.startTime, booking.endTime)],
      ["ยกเลิกโดย", cancelledBy],
    ],
    button: siteButton("จองห้องใหม่", "/rooms"),
  });
};

/** Tells the room admin an approved booking was cancelled, so the room is free again. */
export const sendBookingCancelledToRoomAdmin = async (
  to: string,
  booking: { title: string; startTime: Date; endTime: Date },
  roomName: string,
  bookerName: string
) => {
  await send(to, `ยกเลิกการใช้ห้อง ${roomName}: ${booking.title}`, {
    badge: { text: "ยกเลิกแล้ว", tone: "error" },
    title: "การจองในห้องที่คุณดูแลถูกยกเลิก",
    intro: "การจองที่อนุมัติแล้วรายการนี้ถูกยกเลิก ไม่ต้องเตรียมห้องสำหรับช่วงเวลาดังกล่าว",
    rows: [
      ["หัวข้อ", booking.title],
      ["ห้อง", roomName],
      ["วันที่", emailDate(booking.startTime)],
      ["เวลา", emailTime(booking.startTime, booking.endTime)],
      ["ผู้จอง", bookerName],
    ],
  });
};

/** One-time sign-in code for an EXTERNAL user. */
export const sendLoginCode = async (to: string, code: string, minutes: number) => {
  await send(to, "รหัสเข้าสู่ระบบจองห้องประชุม UTCC", {
    badge: { text: "รหัสเข้าสู่ระบบ", tone: "info" },
    title: "รหัสเข้าสู่ระบบของคุณ",
    intro: `กรอกรหัสนี้ในหน้าเข้าสู่ระบบภายใน ${minutes} นาที รหัสใช้ได้ครั้งเดียว`,
    code,
    note: "หากคุณไม่ได้ขอรหัสนี้ ไม่ต้องดำเนินการใดๆ อย่าส่งต่อรหัสให้ผู้อื่น เจ้าหน้าที่จะไม่ขอรหัสนี้จากคุณ",
  });
};

/** Tells a partner their read-only account is ready. Returns false when mail isn't set up or fails. */
export const sendExternalInvite = async (to: string, name: string, expiresAt: Date): Promise<boolean> => {
  if (!emailConfigured) return false;
  try {
    await send(to, "คุณได้รับสิทธิ์ดูตารางการจองห้องประชุม UTCC", {
      badge: { text: "คำเชิญเข้าใช้งาน", tone: "info" },
      title: `เรียน คุณ${name}`,
      intro: "มหาวิทยาลัยหอการค้าไทยเปิดสิทธิ์ให้คุณดูตารางและรายละเอียดการจองห้องประชุม",
      rows: [
        ["อีเมลที่ใช้", to],
        ["สิทธิ์", "ดูข้อมูลอย่างเดียว"],
        ["ใช้งานได้ถึง", emailDate(expiresAt)],
      ],
      button: siteButton("ไปหน้าเข้าสู่ระบบ", "/auth/login"),
      note: "วิธีเข้าใช้: กรอกอีเมลข้างต้นในช่อง “ล็อกอินด้วยอีเมล แบบรหัสผ่านใช้ครั้งเดียว” แล้วกด “เข้าสู่ระบบ” ระบบจะส่งรหัส 6 หลักให้ทางอีเมลทุกครั้ง ไม่ต้องตั้งรหัสผ่าน",
    });
    return true;
  } catch (error) {
    console.error("External invite email failed:", error);
    return false;
  }
};
