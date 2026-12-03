const { chromium } = require("playwright");
const B = "http://localhost:3001", OUT = "d:/UTCC/yurapon_playgorund/MeetingRoom/public/manual/";
const login = async (b, email) => {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 760 } });
  const { csrfToken } = await (await ctx.request.get(B + "/api/auth/csrf")).json();
  await ctx.request.post(B + "/api/auth/callback/credentials", { form: { csrfToken, email, password: "password", json: "true" } });
  return ctx;
};
const shot = async (p, url, name, before) => {
  await p.goto(B + url, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  if (before) await before(p);
  await p.screenshot({ path: OUT + name + ".png" }); console.log("shot", name);
};
(async () => {
  const b = await chromium.launch();
  const admin = await login(b, "system@example.com"), user = await login(b, "user@example.com");
  const rooms = await (await admin.request.get(B + "/api/rooms")).json();
  const list = Array.isArray(rooms) ? rooms : rooms.rooms;
  const cands = list.filter((r) => r.status !== false && !r.autoApprove && !r.requiresPresidentApproval);
  const ids = [];
  for (const room of cands) {
    if (ids.length) break;
  const titles = ["ประชุมแผนการดำเนินงานประจำปี", "ประชุมคณะอนุกรรมการวิชาการ"];
  for (let i = 0; i < 2; i++) {
    const d = new Date(); d.setDate(d.getDate() + 3 + i); d.setHours(10, 0, 0, 0);
    const e = new Date(d); e.setHours(12);
    const r = await user.request.post(B + "/api/bookings", { data: { roomId: room.id, title: titles[i], description: "ตัวอย่างสำหรับคู่มือ", attendees: Math.min(5, room.capacity), startTime: d.toISOString(), endTime: e.toISOString() } });
    const j = await r.json(); console.log("create", r.status(), j.status || j.error);
    if (j.id) ids.push(j.id); else break;
  }
  }
  try {
    const ap = await admin.newPage(), up = await user.newPage();
    await shot(ap, "/admin/pending-approvals", "pending-approvals");
    await shot(ap, "/admin/bookings", "admin-bookings");
    await shot(up, "/my-bookings", "my-bookings");
  } finally {
    for (const id of ids) {
      const r = await user.request.post(B + `/api/bookings/${id}/cancel`);
      console.log("cancel", id, r.status());
    }
  }
  await b.close();
})();
