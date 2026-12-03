const { chromium } = require("playwright");
const path = require("path");
const BASE = "http://localhost:3001";
const OUT = "d:/UTCC/yurapon_playgorund/MeetingRoom/public/manual";

async function login(ctx, email) {
  const r = await ctx.request.get(BASE + "/api/auth/csrf");
  const { csrfToken } = await r.json();
  await ctx.request.post(BASE + "/api/auth/callback/credentials", {
    form: { csrfToken, email, password: "password", json: "true" },
  });
}

async function shot(page, url, name, opts = {}) {
  await page.goto(BASE + url, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  if (opts.before) await opts.before(page);
  await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage: false });
  console.log("ok", name);
}

(async () => {
  require("fs").mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const mk = async (email) => {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
    if (email) await login(ctx, email);
    return ctx;
  };

  const guest = await (await mk()).newPage();
  await shot(guest, "/auth/login", "login");

  const user = await (await mk("user@example.com")).newPage();
  const rooms = await (await user.request.get(BASE + "/api/rooms")).json();
  const room = (Array.isArray(rooms) ? rooms : rooms.rooms || [])[0];
  await shot(user, "/rooms", "rooms");
  if (room) {
    await shot(user, `/rooms/${room.id}`, "room-detail");
    await shot(user, `/rooms/${room.id}`, "room-form", {
      before: async (p) => {
        const el = p.getByText("ชื่อเรื่องการประชุม").first();
        await el.scrollIntoViewIfNeeded().catch(() => {});
        await p.waitForTimeout(400);
      },
    });
  }
  await shot(user, "/my-bookings", "my-bookings");
  await shot(user, "/schedule", "schedule");
  await shot(user, "/my-bookings", "notifications", {
    before: async (p) => {
      await p.getByRole("button", { name: /แจ้งเตือน/ }).first().click().catch(() => {});
      await p.waitForTimeout(800);
    },
  });

  const admin = await (await mk("admin@example.com")).newPage();
  await shot(admin, "/admin/pending-approvals", "pending-approvals");
  await shot(admin, "/admin/bookings", "admin-bookings");
  await shot(admin, "/admin/reports", "reports");
  await shot(admin, "/admin/my-rooms", "my-rooms");

  const sys = await (await mk("system@example.com")).newPage();
  await shot(sys, "/admin/dashboard", "dashboard");
  await shot(sys, "/admin/users", "users");
  await shot(sys, "/admin/departments", "departments");
  await shot(sys, "/admin/rooms", "admin-rooms");

  await browser.close();
})();
