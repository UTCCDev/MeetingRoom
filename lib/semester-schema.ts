import { z } from "zod";

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง")
  .transform((s) => new Date(`${s}T00:00:00Z`)); // stored as @db.Date

export const semesterSchema = z
  .object({
    acadYear: z.coerce.number().int().min(2500, "ปีการศึกษาไม่ถูกต้อง (พ.ศ.)").max(2700),
    semester: z.coerce.number().int().min(1).max(3),
    startDate: ymd,
    endDate: ymd,
    exams: z
      .array(z.object({ label: z.string().trim().min(1, "กรุณาระบุชื่อช่วงสอบ").max(100), startDate: ymd, endDate: ymd }))
      .max(10)
      .default([]),
  })
  .superRefine((s, ctx) => {
    if (s.endDate < s.startDate) ctx.addIssue({ code: "custom", message: "วันปิดภาคต้องไม่ก่อนวันเปิดภาค", path: ["endDate"] });
    s.exams.forEach((e, i) => {
      if (e.endDate < e.startDate || e.startDate < s.startDate || e.endDate > s.endDate)
        ctx.addIssue({ code: "custom", message: `ช่วงสอบ "${e.label}" ต้องอยู่ภายในภาคเรียน`, path: ["exams", i] });
    });
  });
