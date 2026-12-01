// Delete room-calendar events for bookings that were just cancelled, and clear graphEventId.
// bookings: [{ id, graphEventId, room: { calendarEmail } }]. Needs AZURE_AD_* env vars.
async function token() {
  const { AZURE_AD_CLIENT_ID: id, AZURE_AD_CLIENT_SECRET: secret, AZURE_AD_TENANT_ID: tenant } = process.env;
  if (!id || !secret || !tenant) throw new Error("AZURE_AD_* not set (needed to remove Outlook events)");
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  if (!res.ok) throw new Error(`token ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

async function deleteEvents(prisma, bookings) {
  const withEvent = bookings.filter((b) => b.graphEventId && b.room.calendarEmail);
  if (!withEvent.length) return { deleted: 0, failed: 0 };
  const t = await token();
  let deleted = 0, failed = 0;
  for (const b of withEvent) {
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(b.room.calendarEmail)}/events/${encodeURIComponent(b.graphEventId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${t}` },
    });
    // 404 = already gone.
    if (res.ok || res.status === 404) {
      await prisma.booking.update({ where: { id: b.id }, data: { graphEventId: null } });
      deleted++;
    } else {
      failed++;
      console.log("FAIL outlook delete", b.id, res.status, (await res.text()).slice(0, 200));
    }
  }
  return { deleted, failed };
}

module.exports = { deleteEvents };
