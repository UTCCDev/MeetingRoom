import { TIME_ZONE, formatTime } from "@/lib/format";

// One layout for every email. Mail clients ignore <style> and modern CSS, hence tables and inline styles.
// Callers pass plain text; everything is escaped here.

export const LOGO_CID = "utcc-meetingroom-logo";
const FONT = "font-family:'Sarabun','Leelawadee UI',Tahoma,Arial,sans-serif";
const ORG = "มหาวิทยาลัยหอการค้าไทย";
const SYSTEM = "ระบบจองห้องประชุม UTCC";

const TONES = {
  info: { bg: "#E8E9F6", fg: "#151757" },
  success: { bg: "#EEF9F2", fg: "#146C3A" },
  warning: { bg: "#FFF4CC", fg: "#7A5A00" },
  error: { bg: "#FDF1F1", fg: "#8A1C12" },
};

export interface EmailContent {
  /** Short status shown as a coloured label above the title. */
  badge: { text: string; tone: keyof typeof TONES };
  title: string;
  intro: string;
  /** One-time code, shown large. */
  code?: string;
  rows?: [label: string, value: string][];
  /** Lines shown as a list, e.g. several bookings. */
  items?: string[];
  button?: { text: string; url: string };
  note?: string;
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const longDate = new Intl.DateTimeFormat("th-TH", { timeZone: TIME_ZONE, dateStyle: "full" });

/** "วันศุกร์ที่ 25 ธันวาคม พ.ศ. 2569" */
export const emailDate = (d: Date) => longDate.format(d);

/** "10:00 น." or "10:00–12:00 น." */
export const emailTime = (start: Date, end?: Date) =>
  `${formatTime(start)}${end ? `–${formatTime(end)}` : ""} น.`;

export function renderEmail(c: EmailContent, hasLogo = true): { html: string; text: string } {
  const e = escapeHtml;
  const tone = TONES[c.badge.tone];

  const code = c.code
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr>
<td align="center" bgcolor="#F1F2F8" style="padding:22px 12px;border:1px solid #E2E4EE;border-radius:8px;font-family:Consolas,'Courier New',monospace;font-size:36px;line-height:44px;font-weight:bold;letter-spacing:10px;color:#2E3192">${e(c.code)}</td>
</tr></table>`
    : "";

  const rows = c.rows?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-top:1px solid #E2E4EE">${c.rows
        .map(
          ([label, value]) => `<tr>
<td width="120" valign="top" style="${FONT};padding:12px 12px 12px 0;border-bottom:1px solid #E2E4EE;font-size:14px;line-height:22px;color:#6A6F91">${e(label)}</td>
<td valign="top" style="${FONT};padding:12px 0;border-bottom:1px solid #E2E4EE;font-size:15px;line-height:22px;font-weight:bold;color:#12142E">${e(value)}</td>
</tr>`
        )
        .join("")}</table>`
    : "";

  const items = c.items?.length
    ? `<ul style="${FONT};margin:0 0 24px;padding:0 0 0 20px;font-size:15px;line-height:24px;color:#12142E">${c.items
        .map((i) => `<li style="margin:0 0 8px">${e(i)}</li>`)
        .join("")}</ul>`
    : "";

  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 12px"><tr>
<td bgcolor="#2E3192" style="border-radius:6px"><a href="${e(c.button.url)}" style="${FONT};display:inline-block;padding:13px 28px;font-size:16px;line-height:22px;font-weight:bold;color:#FFFFFF;text-decoration:none">${e(c.button.text)}</a></td>
</tr></table>
<p style="${FONT};margin:0 0 24px;font-size:13px;line-height:20px;color:#6A6F91;word-break:break-all">หรือเปิดลิงก์นี้: ${e(c.button.url)}</p>`
    : "";

  const note = c.note
    ? `<p style="${FONT};margin:0;font-size:14px;line-height:22px;color:#3D4160">${e(c.note)}</p>`
    : "";

  const brand = hasLogo
    ? `<img src="cid:${LOGO_CID}" alt="UTCC Meeting Room" height="56" style="display:block;border:0;height:56px;width:auto;color:#FFFFFF;font-size:20px;font-weight:bold">`
    : "UTCC Meeting Room";

  const html = `<!DOCTYPE html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(c.title)}</title></head>
<body style="margin:0;padding:0;background:#F1F2F8">
<div style="display:none;max-height:0;overflow:hidden">${e(c.intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F1F2F8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="max-width:600px;border:1px solid #E2E4EE">
<tr><td bgcolor="#2E3192" style="${FONT};padding:20px 32px;border-bottom:4px solid #FFC709;font-size:20px;font-weight:bold;color:#FFFFFF">${brand}</td></tr>
<tr><td style="padding:32px">
<span style="${FONT};display:inline-block;padding:4px 12px;border-radius:4px;background:${tone.bg};color:${tone.fg};font-size:13px;line-height:20px;font-weight:bold">${e(c.badge.text)}</span>
<h1 style="${FONT};margin:14px 0 8px;font-size:22px;line-height:32px;font-weight:bold;color:#12142E">${e(c.title)}</h1>
<p style="${FONT};margin:0 0 24px;font-size:16px;line-height:26px;color:#3D4160">${e(c.intro)}</p>
${code}${rows}${items}${button}${note}
</td></tr>
<tr><td bgcolor="#FAFBFD" style="${FONT};padding:20px 32px;border-top:1px solid #E2E4EE;font-size:13px;line-height:20px;color:#6A6F91"><strong style="color:#3D4160">${SYSTEM}</strong><br>${ORG}<br>อีเมลนี้ส่งจากระบบอัตโนมัติ กรุณาอย่าตอบกลับ</td></tr>
</table></td></tr></table>
</body></html>`;

  // The plain-text part helps spam filters and text-only clients.
  const text = [
    c.title,
    c.intro,
    c.code,
    c.rows?.map(([label, value]) => `${label}: ${value}`).join("\n"),
    c.items?.map((i) => `- ${i}`).join("\n"),
    c.button && `${c.button.text}: ${c.button.url}`,
    c.note,
    `${SYSTEM}\n${ORG}\nอีเมลนี้ส่งจากระบบอัตโนมัติ กรุณาอย่าตอบกลับ`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { html, text };
}
