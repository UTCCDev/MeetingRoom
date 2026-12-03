# Manual screenshots (public/manual/*.png)

Requires the dev server on :3001, the seed accounts (user/admin/system@example.com, password "password"),
and Playwright: `npm i -D playwright && npx playwright install chromium`.

1. `node scripts/manual-screenshots/shots.js` — every page shown in /manual.
2. `node scripts/manual-screenshots/shots-with-demo-bookings.js` — creates 2 pending bookings as user@example.com,
   reshoots pending-approvals / admin-bookings / my-bookings, then cancels them (they stay in history as CANCELLED).
3. `node scripts/manual-screenshots/pdf.js` — rebuilds `manual-pdf/manual-<ROLE>.pdf` (the "ดาวน์โหลด PDF" button,
   served by `/api/manual/pdf` per the signed-in role). Run it after changing the manual text or screenshots.
