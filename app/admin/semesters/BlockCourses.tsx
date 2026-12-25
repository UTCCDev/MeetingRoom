"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/app/components/Toast";
import { parseBlockCoursePaste, type CourseRange, type ParsedPaste } from "@/lib/block-course";

type Saved = CourseRange & { sessions?: number };

const thaiDate = (s: string) =>
  new Date(`${s.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
const keyOf = (r: CourseRange) => `${r.courseCode}|${r.section}`;

/** Block-course date ranges of one semester: paste rows from a faculty's sheet, review, save. */
export default function BlockCourses({ semesterId, onSaved }: { semesterId: string; onSaved?: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [paste, setPaste] = useState("");
  const [errors, setErrors] = useState<ParsedPaste["errors"]>([]);
  const [saving, setSaving] = useState(false);

  const load = () =>
    fetch(`/api/admin/semesters/${semesterId}/block-courses`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: any[]) => {
        setRows(list.map((r) => ({ ...r, startDate: r.startDate.slice(0, 10), endDate: r.endDate.slice(0, 10) })));
        setDirty(false);
      });

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semesterId]);

  const addPasted = () => {
    const parsed = parseBlockCoursePaste(paste);
    setErrors(parsed.errors);
    if (!parsed.ranges.length) {
      toast("ไม่พบแถวที่มีรหัสวิชาและวันที่", { type: "error" });
      return;
    }
    // A pasted row replaces an existing row for the same course and section.
    const next = new Map((rows ?? []).map((r) => [keyOf(r), r] as const));
    for (const r of parsed.ranges) next.set(keyOf(r), r);
    setRows([...next.values()].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.courseCode.localeCompare(b.courseCode)));
    setDirty(true);
    setPaste("");
    toast(`เพิ่ม ${parsed.ranges.length} วิชา (ยังไม่บันทึก)`, { type: "success" });
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/semesters/${semesterId}/block-courses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ranges: (rows ?? []).map(({ courseCode, section, startDate, endDate }) => ({ courseCode, section, startDate, endDate })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      toast("บันทึกช่วงเรียน Block course แล้ว", { type: "success" });
      await load();
      onSaved?.();
    } catch (err) {
      toast((err as Error).message, { type: "error" });
    } finally {
      setSaving(false);
    }
  };

  const update = (i: number, patch: Partial<Saved>) => {
    setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, ...patch, sessions: undefined } : r)));
    setDirty(true);
  };

  if (!rows) return <p className="text-body-small text-ink-subtle">กำลังโหลด...</p>;

  return (
    <div className="space-y-3">
      <p className="text-body-small text-ink-muted">
        วิชาที่สอนเป็นช่วง (Module) แต่ API ทะเบียนส่งมาเป็นทั้งเทอม ระบบจะแสดงคาบของวิชาเหล่านี้เฉพาะในช่วงวันที่กำหนด
        และใช้ช่วงนี้ทุกครั้งที่ซิงก์ใหม่
      </p>

      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-body-small">
            <thead>
              <tr className="text-left text-ink-muted">
                <th className="py-1 pr-2">รหัสวิชา</th>
                <th className="py-1 pr-2">กลุ่ม</th>
                <th className="py-1 pr-2">วันเริ่ม</th>
                <th className="py-1 pr-2">วันสิ้นสุด</th>
                <th className="py-1 pr-2">คาบจากทะเบียน</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={keyOf(r)} className="border-t border-line">
                  <td className="py-1 pr-2 font-medium">{r.courseCode}</td>
                  <td className="py-1 pr-2">
                    <input
                      className="input-field w-20"
                      aria-label={`กลุ่มของ ${r.courseCode}`}
                      placeholder="ทุกกลุ่ม"
                      inputMode="numeric"
                      value={r.section ?? ""}
                      onChange={(e) => update(i, { section: e.target.value.trim() === "" ? null : Number(e.target.value) || 0 })}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input type="date" className="input-field" aria-label={`วันเริ่มของ ${r.courseCode}`} value={r.startDate} onChange={(e) => update(i, { startDate: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input type="date" className="input-field" aria-label={`วันสิ้นสุดของ ${r.courseCode}`} value={r.endDate} onChange={(e) => update(i, { endDate: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    {r.sessions == null ? (
                      <span className="text-ink-subtle">—</span>
                    ) : r.sessions === 0 ? (
                      <span className="text-error">ไม่พบในทะเบียน</span>
                    ) : (
                      `${r.sessions} คาบ/สัปดาห์`
                    )}
                  </td>
                  <td className="py-1">
                    <button
                      type="button"
                      className="btn-text"
                      aria-label={`ลบ ${r.courseCode}`}
                      onClick={() => {
                        setRows(rows.filter((_, j) => j !== i));
                        setDirty(true);
                      }}
                    >
                      <span className="icon icon--20" aria-hidden="true">close</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-body-small text-ink-subtle mt-1">
            {rows.length} วิชา · ช่วงเรียน {thaiDate(rows.reduce((a, r) => (r.startDate < a ? r.startDate : a), rows[0].startDate))} –{" "}
            {thaiDate(rows.reduce((a, r) => (r.endDate > a ? r.endDate : a), rows[0].endDate))}
          </p>
        </div>
      )}

      <div className="space-y-2">
        <label htmlFor={`paste-${semesterId}`} className="field-label">วางข้อมูลจาก Excel</label>
        <textarea
          id={`paste-${semesterId}`}
          className="input-field font-mono text-body-small min-h-[100px]"
          placeholder={"คัดลอกแถวจากไฟล์ของคณะมาวางได้ทั้งแถว ระบบจะหา รหัสวิชา, กลุ่ม, วันเริ่ม, วันสิ้นสุด เอง\nเช่น  GE071⇥1⇥12 มกราคม 2570⇥22 มกราคม 2570"}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
        {errors.length > 0 && (
          <ul className="text-body-small text-error list-disc ml-5">
            {errors.slice(0, 10).map((e) => (
              <li key={e.line}>
                แถว {e.line}: {e.error} — <span className="text-ink-muted">{e.text.slice(0, 80)}</span>
              </li>
            ))}
            {errors.length > 10 && <li>และอีก {errors.length - 10} แถว</li>}
          </ul>
        )}
        <div className="flex gap-2 justify-end">
          <button type="button" className="btn-secondary" disabled={!paste.trim()} onClick={addPasted}>
            เพิ่มจากข้อมูลที่วาง
          </button>
          <button type="button" className="btn-primary" disabled={!dirty || saving} onClick={save}>
            {saving ? "กำลังบันทึก..." : "บันทึก"}
          </button>
        </div>
      </div>
    </div>
  );
}
