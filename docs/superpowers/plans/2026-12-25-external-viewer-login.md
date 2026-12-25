# External viewer login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Partner organisations sign in with an emailed one-time code and can only view the schedule and booking details.

**Architecture:** New `EXTERNAL` role with an expiry date. Codes live in `LoginCode` and are verified by a second next-auth credentials provider (`email-otp`). `middleware.ts` refuses every write from an EXTERNAL token; routes check again from the DB.

**Tech Stack:** Next.js 15, Prisma 3 (MySQL), next-auth 4, nodemailer, vitest.

**Spec:** docs/superpowers/specs/2026-12-25-external-viewer-login-design.md

## Global Constraints

- `.env` points at production: never run `prisma migrate` with it. Use a throwaway DB.
- UI and API messages are Thai. Production blocks PUT/DELETE, so writes use POST aliases.
- Code: 6 digits, 10 minutes, single use, 5 attempts, 60 s between requests, 5 per hour. Session: 12 hours.
- `/schedule` and `/api/schedule` keep their current output and stay open without login.

## Review Focus

- Two requests or two verifications at once: only one code sent / one sign-in (conditional updates).
- Account expires or is disabled mid-session: next request is signed out.
- Mail not configured or failing: admin sees a warning, the account is still created.
- Email typed with different case or spaces: still matches.
- Booking id of a rejected/cancelled booking opened by an EXTERNAL user: 404.

## Tasks

- [x] **1. Rules and schema.** `prisma/schema.prisma`, migration `20261225000000_external_users`, `lib/validation.ts` (`Role`, `isAdminRole`, `isAccountUsable`, `canDecide`/`canView`/`presidentFlagFor` deny EXTERNAL), `lib/actor.ts`. Test: `tests/external-user.test.ts`.
- [x] **2. One-time codes.** `lib/login-code.ts` (`requestLoginCode(email)`, `verifyLoginCode(email, code)`), `lib/email.ts` (`sendLoginCode`, `sendExternalInvite`), `POST /api/external-login/request`, provider in `lib/auth.ts`. Test: `tests/login-code.test.ts`.
- [x] **3. Read-only enforcement.** `middleware.ts`, bookings, users/search, rooms, admin bookings/reports routes. Tests: `tests/middleware.test.ts`, existing route tests.
- [x] **4. Admin accounts.** `/api/admin/users`, `/api/admin/users/invite`, users page. Test: `tests/api-external-users.test.ts`.
- [x] **5. Schedule for signed-in users.** `lib/schedule.ts`, `/api/bookings-schedule`, `ScheduleView`, `/bookings-schedule`. Test: `tests/api-schedule.test.ts`.
- [x] **6. UI for EXTERNAL.** Login form, header, home, room page, rooms list, manual.
- [x] **7. Verify.** Tests, type check, build, and a browser run against a throwaway MySQL.
