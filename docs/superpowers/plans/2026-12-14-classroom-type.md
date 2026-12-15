# ห้องเรียน (C), ภาคเรียน, ตารางเรียนทะเบียน, เปิด-ปิดรับจอง และปิดซ่อม — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มห้องประเภท C พร้อมภาคเรียน/ช่วงสอบ, คาบเรียนที่ซิงก์จาก API ทะเบียน, กติกาการจองห้อง C, สวิตช์ `bookable`, การปิดซ่อม (ย้าย/ยกเลิกการจอง) และรวมคาบเรียนในสถิติ

**Architecture:** คาบเรียนเก็บเป็น pattern รายสัปดาห์ (`ClassSession`) แล้วขยายเป็นช่วงเวลาจริงด้วย pure helper ใน `lib/academic-calendar.ts` ที่ทุกจุดอ่านตาราง (เช็กชน, ตารางห้อง, schedule, ค้นห้องว่าง, สถิติ) ใช้ร่วมกัน กติกาการจองเป็น pure function `checkRoomRules` เรียกจาก POST /api/bookings และจาก flow ย้ายห้อง

**Tech Stack:** Next.js App Router, Prisma 3 (PostgreSQL), zod, vitest (mock `@/lib/prisma` ตามแบบ `tests/api-bookings-create.test.ts`)

**Spec:** `docs/superpowers/specs/2026-12-14-classroom-type-design.md`

## Global Constraints

- เขตเวลา Asia/Bangkok (+07:00) สำหรับทุกการแปลงวันที่/เวลา; `endDate` ของภาคเรียน/ช่วงสอบ/ปิดซ่อม นับรวมทั้งวัน
- วันเปิดจองห้อง C = `startDate + 14 วัน`
- ข้อยกเว้นช่วงสอบ: roomAdmin ของห้อง, approvers ของห้อง, SYSTEM_ADMIN เท่านั้น; ข้อยกเว้นนี้ใช้กับช่วงสอบอย่างเดียว
- ห้อง C: `autoApprove=true`, `allowedDepartments` ว่าง, `requiresPresidentApproval=false`, roomAdmin = user email `room_241500@utcc.ac.th`
- ข้อความ error ภาษาไทยตามสเปก: "ห้องนี้ปิดรับจองชั่วคราว", "ห้องปิดปรับปรุง"
- Env: `REGISTRAR_TIMETABLE_URL` (default `http://10.7.45.146:8005/building/class_timetable`)
- คาบเรียน: ไม่เป็น Booking, ไม่ส่ง Graph, ไม่ส่งแจ้งเตือน; **นับในสถิติการใช้ห้อง**

## Review Focus

1. การจองที่คร่อมเที่ยงคืน หรือคร่อมขอบภาคเรียน/ช่วงสอบ (เริ่มในช่วงอนุญาต จบนอกช่วง) ต้องถูกปฏิเสธ — test ใน Task 2 `checkRoomRules rejects booking that ends after semester end`
2. ซิงก์ซ้ำต้องไม่เพิ่มคาบซ้ำ และถ้า API ล่ม/ตอบไม่ใช่ 200 ต้องไม่ลบคาบเดิม — test ใน Task 3 `sync keeps existing sessions when fetch fails`
3. ห้อง `status=false` (Close) ยังต้องรับคาบเรียนจากซิงก์ได้ (ไม่ขึ้นใน unmatched) — test ใน Task 3
4. ย้ายห้องไปห้องที่มีคาบเรียน/ปิดซ่อมในช่วงนั้น ต้องถูกปฏิเสธ (ใช้ `checkRoomRules` เดียวกัน) — test ใน Task 7
5. วันในช่วงสอบต้องไม่มีคาบเรียน ทั้งในตารางและในสถิติ — test ใน Task 2 `expandClassSessions skips exam days`

---

## File Structure

- `prisma/schema.prisma` + migration `20261214000000_classrooms` — enum, Room fields, Semester, ExamPeriod, ClassSession, RoomClosure
- `lib/room-code.ts` — prefix C
- `lib/academic-calendar.ts` — pure: semester lookup, open date, exam check, expand sessions, `checkRoomRules`
- `lib/academic-data.ts` — DB loaders: `loadRoomContext(roomIds, from, to)` คืนข้อมูลที่ pure helper ต้องใช้
- `lib/registrar.ts` — parse API rows, `syncTimetable(acadYear, semester)`
- `lib/classroom-import.ts` — pure: คำนวณ code/ชื่อ/ความจุจาก TSV + UTCCjson
- `scripts/classrooms.tsv`, `scripts/utcc-rooms.json`, `scripts/import-classrooms.js`, `scripts/sync-class-timetable.js`
- `app/api/admin/semesters/...`, `app/admin/semesters/page.tsx`
- `app/api/rooms/[id]/closures/...`, `app/api/bookings/[id]/move/route.ts`
- แก้: `app/api/bookings/route.ts`, `app/api/rooms/route.ts`, `app/api/rooms/[id]/bookings/route.ts`, `app/api/schedule/route.ts`, `app/components/RoomCalendar.tsx`, room form/admin pages, `app/api/admin/dashboard-stats/route.ts`, `app/api/admin/reports/route.ts`

---

### Task 1: Schema และรหัสห้อง C

**Files:**
- Modify: `prisma/schema.prisma`, `lib/room-code.ts`, `lib/room-schema.ts`
- Create: `prisma/migrations/20261214000000_classrooms/migration.sql`
- Test: `tests/room-code.test.ts`

**Interfaces:**
- Produces: `RoomType` มี `"CLASSROOM"`; `ROOM_TYPE_PREFIX.CLASSROOM = "C"`; `ROOM_TYPE_LABELS.CLASSROOM = "ห้องเรียน (C)"`; `ROOM_CODE_PATTERN = /^[MESC]\d{2}[0-9A-Z]{2,3}\d{2}$/`
- Prisma: `Room.bookable Boolean @default(true)`, `Room.registrarRoomCode String? @unique`, `Room.closures RoomClosure[]`, `Room.classSessions ClassSession[]`
- `Semester { id cuid, acadYear Int, semester Int, startDate DateTime @db.Date, endDate DateTime @db.Date, lastSyncAt DateTime?, lastSyncReport Json?, examPeriods ExamPeriod[], classSessions ClassSession[], @@unique([acadYear, semester]) }`
- `ExamPeriod { id, semesterId (onDelete Cascade), label String, startDate @db.Date, endDate @db.Date }`
- `ClassSession { id, semesterId (Cascade), roomId (Cascade), weekday Int /*0=Sun*/, startTime String /*"HH:mm"*/, endTime String, courseCode, courseName, section Int, instructor String?, enrollSeat Int?, facultyName String?, @@index([roomId]) }`
- `RoomClosure { id, roomId (Cascade), startDate @db.Date, endDate @db.Date, reason String, createdById → User, createdAt }`

- [ ] **Step 1: Write failing tests** in `tests/room-code.test.ts`: `buildRoomCode("CLASSROOM","21","4","1") === "C210401"`; `ROOM_CODE_PATTERN.test("C070008") === true`; `ROOM_TYPE_LABELS.CLASSROOM === "ห้องเรียน (C)"`
- [ ] **Step 2: Run** `npx vitest run tests/room-code.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement** changes in `lib/room-code.ts` and enum in `lib/room-schema.ts` (it validates roomType); add schema models above; write migration SQL (`ALTER TYPE "RoomType" ADD VALUE 'CLASSROOM'`, new columns, new tables) and run `npm run db:dev:migrate -- --name classrooms` to verify it applies, then `npx prisma generate`
- [ ] **Step 4: Run** `npx vitest run` — Expected: all PASS
- [ ] **Step 5: Commit** `feat: add classroom room type and academic calendar schema`

### Task 2: Pure academic calendar + กติกาการจอง

**Files:**
- Create: `lib/academic-calendar.ts`
- Test: `tests/academic-calendar.test.ts`

**Interfaces:**
- Produces:
  - `type SemesterInfo = { id: string; startDate: Date; endDate: Date; exams: { startDate: Date; endDate: Date; label: string }[] }`
  - `type SessionPattern = { weekday: number; startTime: string; endTime: string; courseCode: string; section: number; semesterId: string; roomId: string; instructor?: string | null; facultyName?: string | null }`
  - `type Interval = { start: Date; end: Date }`
  - `bookingOpenDate(s: SemesterInfo): Date` — startDate + 14 วัน (00:00 Bangkok)
  - `findSemester(semesters: SemesterInfo[], at: Date): SemesterInfo | null`
  - `examAt(s: SemesterInfo, iv: Interval): boolean` — มีส่วนทับช่วงสอบ
  - `expandClassSessions(patterns: SessionPattern[], semesters: SemesterInfo[], from: Date, to: Date): (SessionPattern & Interval)[]` — ทุกวันที่ weekday ตรงในช่วง [startDate, endDate] ของภาคนั้น ∩ [from,to) ไม่รวมวันในช่วงสอบ
  - `type RuleContext = { room: { roomType: string; status: boolean; bookable: boolean; roomAdminId: string; approverIds: string[] }; semesters: SemesterInfo[]; closures: { startDate: Date; endDate: Date }[]; classes: (SessionPattern & Interval)[] }`
  - `type RuleError = { status: 400|403|404|409; error: string }`
  - `checkRoomRules(ctx: RuleContext, iv: Interval, actor: { id: string; role: string }): RuleError | null` — ลำดับตามสเปก ข้อ 1–5 (status→404, bookable→403 "ห้องนี้ปิดรับจองชั่วคราว", closure→409 "ห้องปิดปรับปรุง", ห้อง C: ไม่อยู่ในภาคเดียวทั้งช่วง/ก่อนวันเปิดจอง→400 ระบุวันเปิดจอง, ช่วงสอบ+ไม่ใช่แอดมิน→403, ชนคาบเรียน→409 ระบุ `courseCode sec section`)

- [ ] **Step 1: Write failing tests** (semester 2569/1: start 2026-06-15, end 2026-10-10, exam "กลางภาค" 2026-08-10..2026-08-16):
  - `bookingOpenDate` → 2026-06-29T00:00+07:00
  - `expandClassSessions` for MON 08:30–10:55 over 2026-08-03..2026-08-24 returns 08-03, 08-17, 08-24 (skips exam days)
  - `checkRoomRules` cases: USER on C before 06-29 → 400; USER in exam week → 403; roomAdmin in exam week → null; approver in exam week → null; overlapping class → 409 with "AC914 sec 1"; `bookable=false` on MEETING room → 403; closure overlap → 409; booking ends after semester end → 400; non-C room ignores semester entirely → null
- [ ] **Step 2: Run** `npx vitest run tests/academic-calendar.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement** the functions above; day arithmetic in Bangkok time (offset +07:00 fixed, no DST)
- [ ] **Step 4: Run** — Expected: PASS
- [ ] **Step 5: Commit** `feat: academic calendar helpers and room booking rules`

### Task 3: Registrar sync

**Files:**
- Create: `lib/registrar.ts`, `lib/academic-data.ts`, `scripts/sync-class-timetable.js`, `app/api/admin/semesters/[id]/sync/route.ts`
- Test: `tests/registrar.test.ts`

**Interfaces:**
- Consumes: Task 2 `expandClassSessions`, `SemesterInfo`
- Produces:
  - `parseTimetableRow(row: any): { roomCode: string; weekday: number; startTime: string; endTime: string; courseCode: string; courseName: string; section: number; instructor: string|null; enrollSeat: number|null; facultyName: string|null } | null` — `weekcall` MON..SUN→1..6,0; `"systimeslot.timeof"`/`"systimeslot_1.timeof"` "HH:mm:ss"→"HH:mm"; null ถ้าข้อมูลไม่ครบ
  - `type SyncReport = { imported: number; unmatched: { roomCode: string; rows: number }[]; conflicts: { bookingId: string; roomId: string; title: string; startTime: string; courseCode: string }[]; capacityFilled: string[] }`
  - `syncTimetable(semesterId: string, fetchImpl = fetch): Promise<SyncReport>` — fetch `${REGISTRAR_TIMETABLE_URL}?acad_year=&semester=`; throw ถ้า HTTP≠200 หรือ `json.status !== 200` **ก่อน**แตะ DB; match ห้องด้วย `registrarRoomCode` (รวมห้อง status=false); ใน `prisma.$transaction`: deleteMany ClassSession ของภาค + createMany; ห้องที่ `capacity===0` → set เป็น max ENROLLSEAT; เก็บ `lastSyncAt`/`lastSyncReport`; หา Booking PENDING/APPROVED ที่ชนกับคาบใหม่ → ใส่ใน `conflicts` และส่งอีเมลแจ้ง roomAdmin ผ่าน `lib/email.ts` (เพิ่ม `sendClassConflictNotice(to: string[], items)`)
  - `loadRoomContext(roomIds: string[], from: Date, to: Date): Promise<Map<string, RuleContext>>` ใน `lib/academic-data.ts`
  - POST `/api/admin/semesters/[id]/sync` (SYSTEM_ADMIN) → 200 `SyncReport` | 502 `{ error }`
- [ ] **Step 1: Write failing tests**: parse the two sample rows from spec (AC914 sec1 THU 11:30–13:55 room "5703" → weekday 4); sync with mocked prisma+fetch: 3 rows (one unknown room "9999") → `imported 2`, `unmatched [{roomCode:"9999",rows:1}]`; room with `status:false` still matched; `sync keeps existing sessions when fetch fails` (fetch returns 500 → throws, `classSession.deleteMany` not called); capacity 0 filled with max ENROLLSEAT, capacity 80 untouched
- [ ] **Step 2: Run** `npx vitest run tests/registrar.test.ts` — FAIL
- [ ] **Step 3: Implement**; CLI script `node scripts/sync-class-timetable.js 2569 1` looks up semester and prints the report as JSON (follow the style of `scripts/import-oa.js` for prisma setup)
- [ ] **Step 4: Run** — PASS
- [ ] **Step 5: Commit** `feat: sync class timetable from registrar API`

### Task 4: นำเข้าห้องเรียน

**Files:**
- Create: `lib/classroom-import.ts`, `scripts/classrooms.tsv` (รายการที่ผู้ใช้ส่งมา ยกเว้น 26101), `scripts/utcc-rooms.json` (สำเนา https://opf.utcc.ac.th/APi/UTCCjson.json แปลงเป็น JSON array ถูกต้อง — ไฟล์ต้นทางมี HTTP header นำหน้าและ object ต่อกันไม่มี comma), `scripts/import-classrooms.js`
- Test: `tests/classroom-import.test.ts`

**Interfaces:**
- Produces: `planClassrooms(rows: { roomNumber: string; detail: string; capacity: number|null }[], located: Record<string, { building: number; floor: number }>, existingCodes: Set<string>): { registrarRoomCode: string; name: string; code: string; status: boolean; capacity: number; derived: boolean; running: boolean }[]`
  - building/floor จาก `located` ก่อน ("ตึก7"→7); ไม่มี → 2 หลักท้าย=ห้อง, 2 หลักแรก≤24 → อาคาร มิฉะนั้นหลักแรก, ที่เหลือ=ชั้น (`derived:true`)
  - code = `C`+BB+FF+RR (RR = 2 หลักท้ายตัวเลข); ถ้ามีตัวอักษรต่อท้ายหรือ code ชน → RR = เลขว่างถัดไปในชั้นเดียวกัน (`running:true`)
  - `name = roomNumber`; `status = detail !== "Close"`; capacity = ค่าไฟล์ หรือ 0
- [ ] **Step 1: Write failing tests**: `21401`→`C210401`; `71008` with located 7/0 → `C070008`; `73021` → `C070021`; `1205A`,`1205B` (located 12/0) → `C120005`, `C120006` both `running`; `9002` unlocated → `C090002` `derived`; `7501` Close → `status:false`; `26101` absent from output when absent from input
- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Implement**; script upserts by `registrarRoomCode` with `roomType CLASSROOM`, `autoApprove true`, `roomAdminId` = user `room_241500@utcc.ac.th` (exit 1 with message if missing), prints list of `derived`/`running` rooms
- [ ] **Step 4: Run** tests PASS, then `node scripts/import-classrooms.js` against dev DB; expect ~224 rooms created, rerun creates 0
- [ ] **Step 5: Commit** `feat: import classrooms`

### Task 5: บังคับกติกาตอนจอง

**Files:**
- Modify: `app/api/bookings/route.ts`
- Test: `tests/api-bookings-create.test.ts`

**Interfaces:**
- Consumes: `loadRoomContext`, `checkRoomRules`
- [ ] **Step 1: Write failing tests** (extend mocks with `semester.findMany`, `classSession.findMany`, `roomClosure.findMany`, room `bookable`/`roomType`): bookable=false → 403 "ห้องนี้ปิดรับจองชั่วคราว"; C room clashing a class → 409; C room before open date → 400; C room by USER in exam week → 403; same by room admin → 201; C room valid slot → 201 APPROVED (autoApprove)
- [ ] **Step 2: Run** `npx vitest run tests/api-bookings-create.test.ts` — FAIL
- [ ] **Step 3: Implement**: after the existing `room.status` check, call `checkRoomRules` with actor = booker; return its `{status,error}`
- [ ] **Step 4: Run** — all PASS (old tests included)
- [ ] **Step 5: Commit** `feat: enforce classroom, bookable and closure rules on booking`

### Task 6: ภาคเรียน (admin) + สวิตช์ห้อง

**Files:**
- Create: `app/api/admin/semesters/route.ts` (GET list, POST), `app/api/admin/semesters/[id]/route.ts` (PUT, DELETE), `app/admin/semesters/page.tsx`
- Modify: `lib/room-schema.ts` (`bookable`, `registrarRoomCode`), room update handler under `app/api/rooms/[id]`, room form + `app/admin/my-rooms/page.tsx` (สวิตช์ "เปิดใช้งานห้อง", "เปิดรับจอง", ช่อง "รหัสห้องทะเบียน"), `app/components/AppHeader.tsx` (เมนู ภาคเรียน สำหรับ SYSTEM_ADMIN), ปุ่มจองในหน้าห้อง (disabled + ข้อความเมื่อ `bookable=false`)
- Test: `tests/api-semesters.test.ts`

**Interfaces:**
- POST/PUT body: `{ acadYear: number; semester: 1|2|3; startDate: "YYYY-MM-DD"; endDate: "YYYY-MM-DD"; exams: { label: string; startDate; endDate }[] }`; ตรวจ endDate ≥ startDate, ช่วงสอบอยู่ในภาค; ซ้ำ (acadYear,semester) → 409; non-SYSTEM_ADMIN → 403. PUT แทนที่ exams ทั้งชุด
- `/api/rooms` และ `/api/rooms/[id]` คืน `bookable`
- [ ] **Step 1: Write failing tests**: create ok 201; USER → 403; exam outside semester → 400; duplicate → 409
- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Implement** API + pages (page shows "วันเปิดจอง" = `bookingOpenDate`, sync button calling Task 3 endpoint and rendering last report: imported / unmatched / conflicts)
- [ ] **Step 4: Run** tests PASS; manual: `npm run dev`, create semester, toggle bookable on a room, confirm book button disabled
- [ ] **Step 5: Commit** `feat: semester admin and room bookable toggle`

### Task 7: ปิดซ่อม + ย้าย/ยกเลิก

**Files:**
- Create: `app/api/rooms/[id]/closures/route.ts` (GET, POST), `app/api/rooms/[id]/closures/[closureId]/route.ts` (DELETE), `app/api/bookings/[id]/move/route.ts`
- Modify: `app/admin/my-rooms/page.tsx` (ส่วน "ปิดซ่อม")
- Test: `tests/api-closures.test.ts`

**Interfaces:**
- POST closure `{ startDate, endDate, reason }` (roomAdmin/approver/SYSTEM_ADMIN) → 201 `{ closure, affected: Booking[] }` (PENDING/APPROVED ที่ทับ)
- GET `/api/bookings/[id]/move?` → `{ candidates: { id, name, code, capacity }[] }`: status && bookable && capacity ≥ attendees && `checkRoomRules(...)===null` && ไม่ชน booking อื่น; ห้องประเภทเดียวกันเรียงก่อน
- POST `/api/bookings/[id]/move` `{ roomId }` → ตรวจกติกาเดิม (409/403 ตาม `checkRoomRules`); ถ้า approver set เดิม (roomAdminId + approvers เท่ากัน) หรือห้องใหม่ autoApprove → คงสถานะ, ไม่งั้น → PENDING + `sendApprovalRequest`; ลบ/สร้าง Graph event ตามกลไกเดิมใน `lib/booking-approval.ts`/`lib/room-calendar.ts`; แจ้งผู้จองด้วย `sendBookingNotification`
- ยกเลิกใช้ endpoint ยกเลิกเดิม
- [ ] **Step 1: Write failing tests**: closure create returns affected booking; move to room with class at that time → 409; move to same-approver room keeps APPROVED; move to other-approver room → PENDING; USER cannot create closure → 403
- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** — PASS
- [ ] **Step 5: Commit** `feat: room closures with move/cancel of affected bookings`

### Task 8: แสดงคาบเรียน/ช่วงสอบ/ปิดซ่อมในตารางและค้นห้องว่าง

**Files:**
- Modify: `app/api/rooms/[id]/bookings/route.ts`, `app/api/schedule/route.ts`, `app/api/rooms/route.ts`, `app/components/RoomCalendar.tsx`
- Test: `tests/api-rooms-list.test.ts`, new `tests/api-room-bookings.test.ts`

**Interfaces:**
- `/api/rooms/[id]/bookings?from=&to=` คืน `{ bookings: [...เดิม], classes: { start, end, courseCode, section, instructor }[], exams: { start, end, label }[], closures: { start, end, reason }[] }` — **breaking shape**: อัปเดตผู้เรียกทุกตัว (grep `/bookings\`` ใน `app/`); default range = วันนี้ → +120 วัน
- `/api/rooms` availability filter ถือว่าห้องไม่ว่างถ้าชนคาบเรียนหรือปิดซ่อม
- [ ] **Step 1: Write failing tests**: room bookings returns a class block on a Monday and none in exam week; rooms list excludes C room busy with class at the searched slot
- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Implement**; RoomCalendar renders classes in a distinct color, exam/closure as full-day bands
- [ ] **Step 4: Run** tests PASS; manual check in browser
- [ ] **Step 5: Commit** `feat: show classes, exams and closures on room schedules`

### Task 9: สถิติรวมคาบเรียน

**Files:**
- Modify: `app/api/admin/dashboard-stats/route.ts`, `app/api/admin/reports/route.ts`, report/dashboard pages
- Test: `tests/api-reports.test.ts`

**Interfaces:**
- ทุกตัวเลขการใช้ห้อง (ชั่วโมง, จำนวนครั้ง, ต่อห้อง) คืน `{ bookings, classes, total }`; คาบเรียนนับจาก `expandClassSessions` ในช่วงรายงาน; สถิติแยกผู้จอง/สถานะอนุมัติ ไม่รวมคาบ; แยกตามคณะใช้ `facultyName`
- [ ] **Step 1: Write failing test**: report over a week with 1 approved 2h booking + 1 class 2h25m → room hours `{bookings:2, classes:2.42, total:4.42}` (2 decimals); exam week yields classes 0
- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npx vitest run` — all PASS
- [ ] **Step 5: Commit** `feat: include class sessions in room usage statistics`
