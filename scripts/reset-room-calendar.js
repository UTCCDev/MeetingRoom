// Wipe EVERY event from the given room mailboxes, then re-push the system's approved, upcoming bookings.
// The bookings table is never changed except graphEventId (cleared, then set to the new event id).
//   node scripts/reset-room-calendar.js                    -> dry run (counts only)
//   node scripts/reset-room-calendar.js --commit           -> delete + recreate
//   --rooms=M241503,M241504   room codes (default: ห้องประชุม 3 and ห้องประชุม 2)
// Needs DATABASE_URL and AZURE_AD_CLIENT_ID / AZURE_AD_CLIENT_SECRET / AZURE_AD_TENANT_ID.
const { PrismaClient } = require("@prisma/client");

const roomsArg = process.argv.find((a) => a.startsWith("--rooms="));
const ROOMS = roomsArg ? roomsArg.slice(8).split(",") : ["M241503", "M241504"];
const commit = process.argv.includes("--commit");
const prisma = new PrismaClient();
const G = "https://graph.microsoft.com/v1.0";
const RUN = Date.now().toString(36); // new transactionId suffix so Graph doesn't dedupe against old events

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const gTime = (d) => ({ dateTime: d.toISOString().replace("Z", ""), timeZone: "UTC" });

async function token() {
  const { AZURE_AD_CLIENT_ID: id, AZURE_AD_CLIENT_SECRET: secret, AZURE_AD_TENANT_ID: tenant } = process.env;
  if (!id || !secret || !tenant) throw new Error("AZURE_AD_* not set");
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!res.ok) throw new Error(`token ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

async function allEvents(t, mb) {
  const out = [];
  let url = `${G}/users/${encodeURIComponent(mb)}/events?$select=id,subject,start,type&$top=500`;
  while (url) {
    const j = await (await fetch(url, { headers: { Authorization: `Bearer ${t}`, Prefer: 'outlook.timezone="UTC"' } })).json();
    if (j.error) throw new Error(`${mb}: ${j.error.code} ${j.error.message}`);
    out.push(...j.value);
    url = j["@odata.nextLink"];
  }
  return out;
}

async function main() {
  const rooms = await prisma.room.findMany({ where: { code: { in: ROOMS } } });
  if (rooms.length !== ROOMS.length || rooms.some((r) => !r.calendarEmail)) throw new Error("room missing or has no calendarEmail");
  const t = await token();

  for (const room of rooms) {
    const mb = room.calendarEmail;
    const events = await allEvents(t, mb);
    const bookings = await prisma.booking.findMany({
      where: { roomId: room.id, status: "APPROVED", endTime: { gt: new Date() } },
      include: { user: { select: { name: true, email: true } }, bookedFor: { select: { name: true, email: true } }, department: { select: { name: true } } },
      orderBy: { startTime: "asc" },
    });
    console.log(`\n${room.code} ${room.name} -> ${mb}`);
    console.log(`  events to delete: ${events.length}   bookings to push: ${bookings.length}`);
    if (!commit) continue;

    let del = 0, delFail = 0;
    for (const e of events) {
      const r = await fetch(`${G}/users/${encodeURIComponent(mb)}/events/${encodeURIComponent(e.id)}`, { method: "DELETE", headers: { Authorization: `Bearer ${t}` } });
      if (r.ok || r.status === 404) del++; else { delFail++; console.log("  DEL FAIL", e.subject, r.status); }
    }
    const cleared = await prisma.booking.updateMany({ where: { roomId: room.id, graphEventId: { not: null } }, data: { graphEventId: null } });
    console.log(`  deleted ${del}, failed ${delFail}; cleared graphEventId on ${cleared.count} bookings`);

    let ok = 0, fail = 0;
    for (const b of bookings) {
      const person = b.bookedFor ?? b.user;
      const who = person.email === "system@example.com" ? b.department?.name || "" : person.name;
      const lines = [who ? `ผู้จอง: ${who}` : "", `จำนวนผู้เข้าร่วม: ${b.attendees} คน`, b.description ? `รายละเอียด: ${b.description}` : ""].filter(Boolean);
      const res = await fetch(`${G}/users/${encodeURIComponent(mb)}/events`, {
        method: "POST",
        headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: who ? `${b.title} · ${who}` : b.title,
          body: { contentType: "HTML", content: lines.map(esc).join("<br>").replace(/\n/g, "<br>") },
          start: gTime(b.startTime),
          end: gTime(b.endTime),
          location: { displayName: `${room.code} (${room.name})` },
          showAs: "busy",
          isReminderOn: false,
          transactionId: `meetingroom-${b.id}-${RUN}`,
        }),
      });
      if (!res.ok) { fail++; console.log("  FAIL", b.id, res.status, (await res.text()).slice(0, 200)); continue; }
      await prisma.booking.update({ where: { id: b.id }, data: { graphEventId: (await res.json()).id } });
      ok++;
    }
    console.log(`  created ${ok}, failed ${fail}`);
  }
  if (!commit) console.log("\ndry run; add --commit");
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
