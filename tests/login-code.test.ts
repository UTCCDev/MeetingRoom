import { beforeEach, describe, expect, it, vi } from "vitest";

// Small in-memory stand-in, so the conditional updates behave as in the database.
const db = vi.hoisted(() => ({ user: null as any, codes: [] as any[] }));
const email = vi.hoisted(() => ({ emailConfigured: true, sendLoginCode: vi.fn(async (_to: string, _code: string) => {}) }));
const matches = vi.hoisted(() => (row: any, where: any): boolean =>
  Object.entries(where).every(([k, v]: [string, any]) => {
    if (k === "OR") return v.some((w: any) => matchesRef.fn(row, w));
    if (v === null || typeof v !== "object" || v instanceof Date) return row[k] === v;
    return (!("lt" in v) || (row[k] !== null && row[k] < v.lt)) && (!("gt" in v) || row[k] > v.gt) && (!("lte" in v) || row[k] <= v.lte);
  }));
const matchesRef = vi.hoisted(() => ({ fn: null as any }));
matchesRef.fn = matches;

vi.mock("@/lib/email", () => email);
vi.mock("@/lib/prisma", () => {
  const apply = (row: any, data: any) => {
    for (const [k, v] of Object.entries<any>(data)) row[k] = v?.increment ? row[k] + v.increment : v;
  };
  const updateMany = (rows: () => any[]) => async ({ where, data }: any) => {
    const hit = rows().filter((r) => matches(r, where));
    hit.forEach((r) => apply(r, data));
    return { count: hit.length };
  };
  return {
    prisma: {
      // The three atomic UPDATEs in lib/login-code.ts.
      $executeRaw: async (sql: TemplateStringsArray, ...v: any[]) => {
        const text = sql.join("?");
        if (text.includes("UPDATE users")) {
          if (db.user.loginCodeSentAt && db.user.loginCodeSentAt >= v[2]) return 0;
          db.user.loginCodeSentAt = v[0];
          return 1;
        }
        const row = db.codes.find((c) => c.id === (text.includes("attempts + 1") ? v[0] : v[1]));
        if (!row || row.usedAt) return 0;
        if (!text.includes("attempts + 1")) row.usedAt = v[0];
        else if (row.attempts < v[1] && row.expiresAt > v[2]) row.attempts++;
        else return 0;
        return 1;
      },
      user: {
        findUnique: async ({ where }: any) => (db.user && db.user.email === where.email.toLowerCase() ? { ...db.user } : null),
      },
      loginCode: {
        count: async ({ where }: any) => db.codes.filter((c) => matches(c, where)).length,
        deleteMany: async ({ where }: any) => void (db.codes = db.codes.filter((c) => !matches(c, where))),
        updateMany: updateMany(() => db.codes),
        create: async ({ data }: any) => void db.codes.push({ id: `c${db.codes.length}`, attempts: 0, usedAt: null, createdAt: new Date(), ...data }),
        findFirst: async ({ where }: any) => {
          const hit = db.codes.filter((c) => matches(c, where)).at(-1);
          return hit ? { ...hit } : null;
        },
      },
    },
  };
});

import { requestLoginCode, verifyLoginCode } from "@/lib/login-code";

const EMAIL = "partner@company.com";
const sentCode = () => email.sendLoginCode.mock.calls.at(-1)![1];
const wrong = () => (sentCode() === "000000" ? "111111" : "000000");
const wait = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-25T03:00:00Z"));
  vi.clearAllMocks();
  process.env.NEXTAUTH_SECRET = "test-secret";
  db.codes = [];
  db.user = { id: "x1", email: EMAIL, name: "P", role: "EXTERNAL", active: true, expiresAt: new Date("2027-06-01"), loginCodeSentAt: null };
});

describe("one-time login codes", () => {
  it("emails a 6-digit code, stores only its hash, and signs in once", async () => {
    await requestLoginCode(EMAIL);
    const code = sentCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(db.codes)).not.toContain(code);
    expect(await verifyLoginCode(EMAIL, code)).toMatchObject({ id: "x1" });
    expect(await verifyLoginCode(EMAIL, code)).toBeNull();
  });

  it("accepts the email with other case and spaces, and a code typed with a space", async () => {
    await requestLoginCode(`  Partner@Company.com `);
    const c = sentCode();
    expect(await verifyLoginCode(` PARTNER@company.com`, `${c.slice(0, 3)} ${c.slice(3)}`)).not.toBeNull();
  });

  it("rejects a wrong code, and any code after 5 wrong tries", async () => {
    await requestLoginCode(EMAIL);
    for (let i = 0; i < 5; i++) expect(await verifyLoginCode(EMAIL, wrong())).toBeNull();
    expect(await verifyLoginCode(EMAIL, sentCode())).toBeNull();
  });

  it("still accepts the right code on the 5th try", async () => {
    await requestLoginCode(EMAIL);
    for (let i = 0; i < 4; i++) await verifyLoginCode(EMAIL, wrong());
    expect(await verifyLoginCode(EMAIL, sentCode())).not.toBeNull();
  });

  it("expires after 10 minutes", async () => {
    await requestLoginCode(EMAIL);
    wait(10 * 60);
    expect(await verifyLoginCode(EMAIL, sentCode())).toBeNull();
  });

  it("a new code replaces the old one", async () => {
    await requestLoginCode(EMAIL);
    const first = sentCode();
    wait(61);
    await requestLoginCode(EMAIL);
    if (first !== sentCode()) expect(await verifyLoginCode(EMAIL, first)).toBeNull();
    expect(await verifyLoginCode(EMAIL, sentCode())).not.toBeNull();
  });

  it("only one sign-in when the same code is submitted twice at once", async () => {
    await requestLoginCode(EMAIL);
    const results = await Promise.all([verifyLoginCode(EMAIL, sentCode()), verifyLoginCode(EMAIL, sentCode())]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("sends one code per 60 seconds, even for simultaneous requests", async () => {
    await Promise.all([requestLoginCode(EMAIL), requestLoginCode(EMAIL)]);
    wait(30);
    await requestLoginCode(EMAIL);
    expect(email.sendLoginCode).toHaveBeenCalledTimes(1);
  });

  it("sends at most 5 codes an hour", async () => {
    for (let i = 0; i < 8; i++) {
      await requestLoginCode(EMAIL);
      wait(61);
    }
    expect(email.sendLoginCode).toHaveBeenCalledTimes(5);
  });

  it.each([
    ["unknown address", () => (db.user = null)],
    ["staff account", () => (db.user.role = "USER")],
    ["disabled account", () => (db.user.active = false)],
    ["expired account", () => (db.user.expiresAt = new Date("2026-12-24"))],
  ])("sends nothing to: %s", async (_name, change) => {
    change();
    await requestLoginCode(EMAIL);
    expect(email.sendLoginCode).not.toHaveBeenCalled();
  });

  it("a code stops working when the account is disabled after it was sent", async () => {
    await requestLoginCode(EMAIL);
    db.user.active = false;
    expect(await verifyLoginCode(EMAIL, sentCode())).toBeNull();
  });
});
