// Builds manual-pdf/manual-<ROLE>.pdf from the /manual page's print layout, one per role.
// Needs the dev server on :3001, the seed accounts and Playwright (see README.md).
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const BASE = process.env.BASE_URL || "http://localhost:3001";
const OUT = path.join(__dirname, "..", "..", "manual-pdf");
const ACCOUNTS = { USER: "user@example.com", ROOM_ADMIN: "admin@example.com", SYSTEM_ADMIN: "system@example.com" };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const [role, email] of Object.entries(ACCOUNTS)) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const { csrfToken } = await (await ctx.request.get(BASE + "/api/auth/csrf")).json();
    await ctx.request.post(BASE + "/api/auth/callback/credentials", {
      form: { csrfToken, email, password: "password", json: "true" },
    });
    const page = await ctx.newPage();
    await page.goto(BASE + "/manual", { waitUntil: "networkidle" });
    await page.waitForSelector("#manual-print", { state: "attached" });
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ media: "print" });
    // Wait for every screenshot in the print copy to finish loading.
    await page.evaluate(() =>
      Promise.all([...document.querySelectorAll("#manual-print img")].map((img) => img.complete || new Promise((r) => (img.onload = img.onerror = r))))
    );
    const file = path.join(OUT, `manual-${role}.pdf`);
    await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
    console.log("wrote", file);
    await ctx.close();
  }
  await browser.close();
})();
