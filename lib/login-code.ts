import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { emailConfigured, sendLoginCode } from "@/lib/email";
import { isAccountUsable, isExternalRole } from "@/lib/validation";

export const CODE_MINUTES = 10;
export const MAX_ATTEMPTS = 5;
export const RESEND_SECONDS = 60;
export const MAX_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

// The limits below use raw UPDATEs on purpose: Prisma 3's updateMany SELECTs the matching ids first and
// then updates by id only, so parallel requests could all pass the same check. One UPDATE is atomic.

/** Keyed hash: a leaked table can't be brute-forced (only 1M codes) without the server secret. */
function hashCode(userId: string, code: string): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`${userId}:${code}`).digest("hex");
}

async function findExternalUser(email: string) {
  const address = email.trim();
  if (!address) return null;
  const user = await prisma.user.findUnique({ where: { email: address } });
  return user && isExternalRole(user.role) && isAccountUsable(user) ? user : null;
}

/**
 * Emails a new code when the address belongs to a usable EXTERNAL account; otherwise does
 * nothing. Callers must answer the same either way.
 */
export async function requestLoginCode(email: string): Promise<void> {
  const user = await findExternalUser(email);
  if (!user) return;

  const now = new Date();
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  if ((await prisma.loginCode.count({ where: { userId: user.id, createdAt: { gt: hourAgo } } })) >= MAX_PER_HOUR) return;

  // Of several requests at once, only one gets to send.
  const resendAfter = new Date(now.getTime() - RESEND_SECONDS * 1000);
  const claimed = await prisma.$executeRaw`
    UPDATE users SET loginCodeSentAt = ${now}
    WHERE id = ${user.id} AND (loginCodeSentAt IS NULL OR loginCodeSentAt < ${resendAfter})`;
  if (claimed !== 1) return;

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await prisma.loginCode.deleteMany({ where: { userId: user.id, createdAt: { lte: hourAgo } } });
  await prisma.loginCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } });
  await prisma.loginCode.create({
    data: { userId: user.id, codeHash: hashCode(user.id, code), expiresAt: new Date(now.getTime() + CODE_MINUTES * 60 * 1000) },
  });

  // Local development without a mail server: show the code in the terminal. Never in production.
  if (!emailConfigured) {
    if (process.env.NODE_ENV === "development") console.log(`[login-code] ${user.email}: ${code}`);
    else console.error("[login-code] email is not configured; the code was not sent.");
    return;
  }
  await sendLoginCode(user.email, code, CODE_MINUTES);
}

/** The user when the code is right, else null. Every try counts, and a code works once. */
export async function verifyLoginCode(email: string, code: string) {
  const digits = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return null;
  const user = await findExternalUser(email);
  if (!user) return null;

  const latest = await prisma.loginCode.findFirst({
    where: { userId: user.id, usedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!latest) return null;

  // Count the try before comparing, so parallel guesses can't exceed the limit.
  const counted = await prisma.$executeRaw`
    UPDATE login_codes SET attempts = attempts + 1
    WHERE id = ${latest.id} AND usedAt IS NULL AND attempts < ${MAX_ATTEMPTS} AND expiresAt > ${new Date()}`;
  if (counted !== 1) return null;

  if (!timingSafeEqual(Buffer.from(latest.codeHash), Buffer.from(hashCode(user.id, digits)))) return null;

  const used = await prisma.$executeRaw`
    UPDATE login_codes SET usedAt = ${new Date()} WHERE id = ${latest.id} AND usedAt IS NULL`;
  return used === 1 ? user : null;
}
