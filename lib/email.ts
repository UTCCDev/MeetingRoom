import nodemailer from "nodemailer";
import { formatDate, formatTime } from "@/lib/format";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const smtp = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: parseInt(process.env.EMAIL_PORT || "587"),
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
});

// .env.example ships placeholder credentials; treat those as "email not set up"
// instead of failing every send with 535 BadCredentials.
const PLACEHOLDER_USERS = ["your-email@gmail.com"];
const emailConfigured =
  !!process.env.EMAIL_HOST &&
  !!process.env.EMAIL_USER &&
  !!process.env.EMAIL_PASSWORD &&
  !PLACEHOLDER_USERS.includes(process.env.EMAIL_USER.trim().toLowerCase());

if (!emailConfigured) {
  console.warn("[email] EMAIL_USER/EMAIL_PASSWORD are not set (still the .env.example placeholders); booking emails are skipped.");
}

const transporter = {
  sendMail: async (mail: nodemailer.SendMailOptions) => {
    if (!emailConfigured) return;
    await smtp.sendMail(mail);
  },
};

export const sendBookingNotification = async (
  to: string | string[],
  bookingTitle: string,
  status: "APPROVED" | "REJECTED",
  roomName: string,
  startTime: Date,
  rejectionReason?: string
) => {
  const subject =
    status === "APPROVED"
      ? `การจองห้องประชุมของคุณได้รับการอนุมัติ`
      : `การจองห้องประชุมของคุณถูกปฏิเสธ`;

  const message = `
    <h2>${subject}</h2>
    <p>สถานะการจอง: <strong>${status === "APPROVED" ? "อนุมัติแล้ว" : "ปฏิเสธ"}</strong></p>
    <p>ห้องประชุม: ${escapeHtml(roomName)}</p>
    <p>หัวข้อการประชุม: ${escapeHtml(bookingTitle)}</p>
    <p>เวลาเริ่มต้น: ${formatDate(startTime)} ${formatTime(startTime)} น.</p>
    ${rejectionReason ? `<p>เหตุผลการปฏิเสธ: ${escapeHtml(rejectionReason)}</p>` : ""}
  `;

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to,
      subject,
      html: message,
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
  const base = (process.env.NEXTAUTH_URL || "").replace(/\/$/, "");
  const link = `${base}/admin/pending-approvals`;
  const roomFull = place?.code ? `${roomName} (${place.code})` : roomName;
  const subject = `คำขอจองห้อง ${roomFull} รอการอนุมัติ`;

  const message = `
    <h2>มีคำขอจองห้องประชุมรอการอนุมัติ</h2>
    <p><strong>${escapeHtml(booking.title)} - ${escapeHtml(roomFull)}</strong></p>
    <p>สถานที่: ${escapeHtml(place?.location || "-")}</p>
    <p>ผู้ขอ: <strong>${escapeHtml(requesterName)}</strong></p>
    <p>เวลา: ${formatDate(booking.startTime)} ${formatTime(booking.startTime)}–${formatTime(booking.endTime)} น.</p>
    <p>ผู้เข้าร่วม: ${booking.attendees} คน</p>
    <p style="margin-top:24px">
      <a href="${link}" style="background:#2E3192;color:#fff;padding:12px 28px;border-radius:4px;text-decoration:none;display:inline-block">
        ตรวจสอบและอนุมัติ
      </a>
    </p>
  `;

  await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, html: message });
};

/** Tells a room admin that newly synced class periods clash with existing bookings. */
export const sendClassConflictNotice = async (
  to: string[],
  items: { title: string; startTime: string; courseCode: string; section: number }[]
) => {
  const base = (process.env.NEXTAUTH_URL || "").replace(/\/$/, "");
  const rows = items
    .map((i) => {
      const t = new Date(i.startTime);
      return `<li>${escapeHtml(i.title)} — ${formatDate(t)} ${formatTime(t)} น. (ชนกับ ${escapeHtml(i.courseCode)} sec ${i.section})</li>`;
    })
    .join("");
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to,
    subject: `มีการจองห้องเรียนชนกับตารางเรียนใหม่ ${items.length} รายการ`,
    html: `<h2>ตารางเรียนจากทะเบียนชนกับการจองที่มีอยู่</h2><ul>${rows}</ul>
      <p>กรุณาย้ายห้องหรือยกเลิกการจองที่ <a href="${base}/admin/my-rooms">ห้องของฉัน</a></p>`,
  });
};

/** Tells the booker their booking was moved to another room (e.g. the old room is under repair). */
export const sendBookingMoved = async (
  to: string[],
  title: string,
  fromRoom: string,
  toRoom: string,
  startTime: Date,
  pending: boolean
) => {
  if (!to.length) return;
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to,
    subject: `การจอง "${title}" ถูกย้ายไป ${toRoom}`,
    html: `<h2>การจองของคุณถูกย้ายห้อง</h2>
      <p>หัวข้อ: ${escapeHtml(title)}</p>
      <p>เวลา: ${formatDate(startTime)} ${formatTime(startTime)} น.</p>
      <p>จาก: ${escapeHtml(fromRoom)} → <strong>${escapeHtml(toRoom)}</strong></p>
      ${pending ? "<p>ห้องใหม่ต้องรอผู้ดูแลห้องอนุมัติอีกครั้ง</p>" : ""}`,
  });
};

/** Tells the booker their booking was cancelled because the room is closed for repair. */
export const sendBookingCancelledForRepair = async (to: string[], title: string, roomName: string, startTime: Date, reason: string) => {
  if (!to.length) return;
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to,
    subject: `การจอง "${title}" ถูกยกเลิก เนื่องจากห้องปิดปรับปรุง`,
    html: `<h2>การจองของคุณถูกยกเลิก</h2>
      <p>หัวข้อ: ${escapeHtml(title)}</p>
      <p>ห้อง: ${escapeHtml(roomName)}</p>
      <p>เวลา: ${formatDate(startTime)} ${formatTime(startTime)} น.</p>
      <p>เหตุผล: ห้องปิดปรับปรุง — ${escapeHtml(reason)}</p>
      <p>กรุณาจองห้องอื่นแทน</p>`,
  });
};
