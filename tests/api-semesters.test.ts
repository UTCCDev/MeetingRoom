import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => {
  const p: any = {
    user: { findUnique: vi.fn() },
    semester: { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
    examPeriod: { deleteMany: vi.fn() },
  };
  p.$transaction = vi.fn(async (f: any) => f(p));
  return p;
});
const session = vi.hoisted(() => ({ value: { user: { id: "sa" } } as any }));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => session.value) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

import { POST } from "@/app/api/admin/semesters/route";

const body = (over = {}) => ({
  acadYear: 2569,
  semester: 1,
  startDate: "2026-06-15",
  endDate: "2026-10-10",
  exams: [{ label: "กลางภาค", startDate: "2026-08-10", endDate: "2026-08-16" }],
  ...over,
});
const call = (b: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(b) }) as any);

beforeEach(() => {
  vi.clearAllMocks();
  prisma.user.findUnique.mockResolvedValue({ id: "sa", role: "SYSTEM_ADMIN", active: true });
  prisma.semester.create.mockImplementation(async ({ data }: any) => ({ id: "s1", ...data }));
});

describe("POST /api/admin/semesters", () => {
  it("creates a semester with exams", async () => {
    const res = await call(body());
    expect(res.status).toBe(201);
    const data = prisma.semester.create.mock.calls[0][0].data;
    expect(data.startDate.toISOString()).toBe("2026-06-15T00:00:00.000Z");
    expect(data.examPeriods.create).toHaveLength(1);
  });
  it("USER → 403", async () => {
    prisma.user.findUnique.mockResolvedValue({ id: "sa", role: "USER", active: true });
    expect((await call(body())).status).toBe(403);
  });
  it("exam outside semester → 400", async () => {
    expect((await call(body({ exams: [{ label: "x", startDate: "2026-10-09", endDate: "2026-10-12" }] }))).status).toBe(400);
  });
  it("end before start → 400", async () => {
    expect((await call(body({ endDate: "2026-06-01" }))).status).toBe(400);
  });
  it("duplicate → 409", async () => {
    prisma.semester.create.mockRejectedValue({ code: "P2002" });
    expect((await call(body())).status).toBe(409);
  });
});
