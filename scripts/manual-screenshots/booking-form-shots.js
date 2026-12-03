const { chromium } = require("playwright");
const B = "http://localhost:3001", OUT = "d:/UTCC/yurapon_playgorund/MeetingRoom/public/manual/";
// Outline the given fields and crop the form from its top to just below the last one.
async function shotFields(p, card, sels, name) {
  await p.addStyleTag({ content: sels.map((s) => `${s}, ${s} ~ *`).join(",") + "{}" });
  for (const s of sels) await p.locator(s).evaluate((el) => {
    const box = el.closest("div.relative") || el.parentElement;
    box.style.outline = "3px solid #F5A623"; box.style.outlineOffset = "4px"; box.style.borderRadius = "8px";
  });
  const c = await card.boundingBox();
  const last = await p.locator(sels[sels.length - 1]).boundingBox();
  await p.screenshot({ path: OUT + name + ".png", clip: { x: c.x - 16, y: c.y - 16, width: c.width + 32, height: last.y + last.height - c.y + 40 } });
  console.log("shot", name);
}
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  const { csrfToken } = await (await ctx.request.get(B + "/api/auth/csrf")).json();
  await ctx.request.post(B + "/api/auth/callback/credentials", { form: { csrfToken, email: "user@example.com", password: "password", json: "true" } });
  const rooms = await (await ctx.request.get(B + "/api/rooms")).json();
  const p = await ctx.newPage();
  for (const room of (Array.isArray(rooms) ? rooms : rooms.rooms)) {
    await p.goto(B + "/rooms/" + room.id, { waitUntil: "networkidle" }); await p.waitForTimeout(1000);
    if (await p.locator("#booking-department").count()) { console.log("room", room.name); break; }
  }
  await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  const card = p.locator("#booking-department").locator("xpath=ancestor::form[1]");
  await p.locator("#booking-title, [name=title]").first().fill("ประชุมคณะกรรมการบริหาร").catch(() => {});
  await card.scrollIntoViewIfNeeded();
  const own = await p.locator("#booking-department").innerText();
  console.log("own dept:", own);
  await shotFields(p, card, ["#booking-department"], "book-self");
  await p.locator("#booking-department").click();
  await p.waitForTimeout(400);
  const opts = p.getByRole("option");
  console.log("options", await opts.count());
  const n = await opts.count();
  for (let i = 0; i < n; i++) {
    const t = (await opts.nth(i).innerText()).trim();
    if (t && t !== own.trim() && t !== "ไม่ระบุ") { await opts.nth(i).click(); console.log("picked", t); break; }
  }
  await p.waitForTimeout(500);
  await p.mouse.click(5, 5);
  await p.waitForTimeout(400);
  await shotFields(p, card, ["#booking-department", "#booking-for"], "book-other");
  await b.close();
})();
