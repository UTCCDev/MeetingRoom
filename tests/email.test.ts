import { beforeEach, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => {
  Object.assign(process.env, {
    EMAIL_HOST: "smtp.test", EMAIL_USER: "noreply@utcc.ac.th", EMAIL_PASSWORD: "x",
    EMAIL_FROM: "noreply@utcc.ac.th", NEXTAUTH_URL: "https://rooms.test/",
  });
  return vi.fn(async (_mail: any) => {});
});
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

import * as email from "@/lib/email";

const start = new Date("2026-12-25T03:00:00Z");
const end = new Date("2026-12-25T05:00:00Z");
const evil = `<a href="https://evil.test">x</a>`;
const last = () => sendMail.mock.calls[sendMail.mock.calls.length - 1][0];

beforeEach(() => sendMail.mockClear());

it("sends the code as HTML and text, with a sender name and the attached logo", async () => {
  await email.sendLoginCode("a@b.test", "012345", 10);
  const mail = last();
  expect(mail.from).toEqual({ name: "ระบบจองห้องประชุม UTCC", address: "noreply@utcc.ac.th" });
  expect(mail.html).toContain("012345");
  expect(mail.text).toContain("012345");
  expect(mail.html).toContain(`cid:${mail.attachments[0].cid}`);
});

it("escapes user text in every email", async () => {
  await email.sendBookingNotification("a@b.test", evil, "REJECTED", evil, start, evil);
  await email.sendApprovalRequest("a@b.test", { title: evil, attendees: 1, startTime: start, endTime: end }, evil, evil, { code: evil, location: evil });
  await email.sendBookingCancelled(["a@b.test"], { title: evil, startTime: start, endTime: end }, evil, evil);
  await email.sendBookingCancelledToRoomAdmin("a@b.test", { title: evil, startTime: start, endTime: end }, evil, evil);
  await email.sendExternalInvite("a@b.test", evil, end);
  expect(sendMail).toHaveBeenCalledTimes(5);
  for (const [mail] of sendMail.mock.calls) expect(mail.html).not.toContain(evil);
});

it("shows Bangkok time and links to the approval page", async () => {
  await email.sendApprovalRequest("a@b.test", { title: "t", attendees: 8, startTime: start, endTime: end }, "R", "N");
  expect(last().html).toContain("10:00–12:00 น.");
  expect(last().html).toContain('href="https://rooms.test/admin/pending-approvals"');
});
