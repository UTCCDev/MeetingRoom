"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import AppHeader from "@/app/components/AppHeader";
import { useToast } from "@/app/components/Toast";
import BlockCourses from "./BlockCourses";

type Exam = { label: string; startDate: string; endDate: string };
type SyncReport = {
  imported: number;
  skipped: number;
  unmatched: { roomCode: string; rows: number }[];
  conflicts: { bookingId: string; title: string; startTime: string; courseCode: string; section: number }[];
  capacityFilled: string[];
  blockCourses?: number;
};
interface Semester {
  id: string;
  acadYear: number;
  semester: number;
  startDate: string;
  endDate: string;
  examPeriods: Exam[];
  lastSyncAt: string | null;
  lastSyncReport: SyncReport | null;
  _count: { classSessions: number };
}
type Form = { id?: string; acadYear: string; semester: string; startDate: string; endDate: string; exams: Exam[] };

const ymd = (iso: string) => iso.slice(0, 10);
const thaiDate = (s: string) =>
  new Date(`${ymd(s)}T00:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
const addDays = (s: string, n: number) => {
  const d = new Date(`${ymd(s)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString();
};
const empty = (): Form => ({
  acadYear: String(new Date().getFullYear() + 543),
  semester: "1",
  startDate: "",
  endDate: "",
  exams: [
    { label: "สอบกลางภาค", startDate: "", endDate: "" },
    { label: "สอบปลายภาค", startDate: "", endDate: "" },
  ],
});

async function post(url: string, body?: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "บันทึกไม่สำเร็จ");
  return data;
}

export default function SemestersPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const toast = useToast();
  const [list, setList] = useState<Semester[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [blockOpen, setBlockOpen] = useState<string | null>(null);

  const load = () =>
    fetch("/api/admin/semesters")
      .then((r) => (r.ok ? r.json() : []))
      .then(setList)
      .finally(() => setIsLoading(false));

  useEffect(() => {
    if (status === "authenticated") {
      if ((session?.user as any)?.role !== "SYSTEM_ADMIN") router.push("/");
      else load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const save = async () => {
    if (!form) return;
    const body = {
      acadYear: Number(form.acadYear),
      semester: Number(form.semester),
      startDate: form.startDate,
      endDate: form.endDate,
      exams: form.exams.filter((e) => e.startDate && e.endDate),
    };
    try {
      await post(form.id ? `/api/admin/semesters/${form.id}/update` : "/api/admin/semesters", body);
      toast("บันทึกภาคเรียนแล้ว", { type: "success" });
      setForm(null);
      load();
    } catch (err) {
      toast((err as Error).message, { type: "error" });
    }
  };

  const sync = async (s: Semester) => {
    setSyncing(s.id);
    try {
      const r: SyncReport = await post(`/api/admin/semesters/${s.id}/sync`);
      toast(`ซิงก์แล้ว ${r.imported} คาบ`, { type: "success" });
      load();
    } catch (err) {
      toast((err as Error).message, { type: "error" });
    } finally {
      setSyncing(null);
    }
  };

  const remove = async (s: Semester) => {
    if (!confirm(`ลบภาคเรียน ${s.semester}/${s.acadYear} และคาบเรียนทั้งหมดของภาคนี้?`)) return;
    try {
      await post(`/api/admin/semesters/${s.id}/delete`);
      toast("ลบภาคเรียนแล้ว", { type: "success" });
      load();
    } catch (err) {
      toast((err as Error).message, { type: "error" });
    }
  };

  const setExam = (i: number, patch: Partial<Exam>) =>
    setForm((f) => f && { ...f, exams: f.exams.map((e, j) => (j === i ? { ...e, ...patch } : e)) });

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader title="ภาคเรียน" breadcrumbs={[{ label: "ภาคเรียน" }]} />
      <main className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        <p className="text-body-medium text-ink-muted">
          ห้องเรียน (C) จองได้ตั้งแต่วันเปิดภาค + 14 วัน ถึงวันปิดภาค ยกเว้นช่วงสอบ (ผู้ดูแลห้องจองช่วงสอบได้เป็นกรณีพิเศษ)
        </p>

        {!form && (
          <button className="btn-primary" onClick={() => setForm(empty())}>
            <span className="icon icon--20" aria-hidden="true">add</span>
            เพิ่มภาคเรียน
          </button>
        )}

        {form && (
          <form
            className="card space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label htmlFor="sem-year" className="field-label">ปีการศึกษา (พ.ศ.)</label>
                <input id="sem-year" className="input-field" inputMode="numeric" value={form.acadYear} onChange={(e) => setForm({ ...form, acadYear: e.target.value })} />
              </div>
              <div>
                <label htmlFor="sem-no" className="field-label">ภาคเรียน</label>
                <select id="sem-no" className="input-field" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })}>
                  <option value="1">1</option>
                  <option value="2">2</option>
                  <option value="3">3 (ฤดูร้อน)</option>
                </select>
              </div>
              <div>
                <label htmlFor="sem-start" className="field-label">วันเปิดภาค</label>
                <input id="sem-start" type="date" className="input-field" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
              </div>
              <div>
                <label htmlFor="sem-end" className="field-label">วันปิดภาค</label>
                <input id="sem-end" type="date" className="input-field" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
              </div>
            </div>
            {form.startDate && (
              <p className="text-body-small text-ink-muted">เปิดให้จองห้องเรียนตั้งแต่ {thaiDate(addDays(form.startDate, 14))}</p>
            )}

            <fieldset className="space-y-2">
              <legend className="field-label">ช่วงสอบ</legend>
              {form.exams.map((ex, i) => (
                <div key={i} className="grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center">
                  <input className="input-field" aria-label="ชื่อช่วงสอบ" value={ex.label} onChange={(e) => setExam(i, { label: e.target.value })} />
                  <input type="date" className="input-field" aria-label="วันเริ่มสอบ" value={ex.startDate} onChange={(e) => setExam(i, { startDate: e.target.value })} />
                  <input type="date" className="input-field" aria-label="วันสุดท้ายของการสอบ" value={ex.endDate} onChange={(e) => setExam(i, { endDate: e.target.value })} />
                  <button type="button" className="btn-text" aria-label="ลบช่วงสอบ" onClick={() => setForm({ ...form, exams: form.exams.filter((_, j) => j !== i) })}>
                    <span className="icon icon--20" aria-hidden="true">close</span>
                  </button>
                </div>
              ))}
              <button type="button" className="btn-text" onClick={() => setForm({ ...form, exams: [...form.exams, { label: "", startDate: "", endDate: "" }] })}>
                <span className="icon icon--20" aria-hidden="true">add</span>
                เพิ่มช่วงสอบ
              </button>
            </fieldset>

            <div className="flex gap-2 justify-end">
              <button type="button" className="btn-secondary" onClick={() => setForm(null)}>ยกเลิก</button>
              <button type="submit" className="btn-primary" disabled={!form.startDate || !form.endDate}>บันทึก</button>
            </div>
          </form>
        )}

        {isLoading ? (
          <p className="text-ink-subtle">กำลังโหลด...</p>
        ) : list.length === 0 ? (
          <p className="card text-ink-subtle">ยังไม่มีภาคเรียน</p>
        ) : (
          list.map((s) => {
            const r = s.lastSyncReport;
            return (
              <section key={s.id} className="card space-y-3">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="flex-1 min-w-[220px]">
                    <h2 className="text-title-large">ภาคเรียนที่ {s.semester}/{s.acadYear}</h2>
                    <p className="text-body-medium text-ink-muted">
                      {thaiDate(s.startDate)} – {thaiDate(s.endDate)} · เปิดจองห้องเรียน {thaiDate(addDays(s.startDate, 14))}
                    </p>
                    {s.examPeriods.map((e, i) => (
                      <p key={i} className="text-body-small text-ink-subtle">
                        {e.label}: {thaiDate(e.startDate)} – {thaiDate(e.endDate)}
                      </p>
                    ))}
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <button className="btn-primary" disabled={syncing === s.id} onClick={() => sync(s)}>
                      <span className="icon icon--20" aria-hidden="true">sync</span>
                      {syncing === s.id ? "กำลังซิงก์..." : "ซิงก์ตารางเรียน"}
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() =>
                        setForm({
                          id: s.id,
                          acadYear: String(s.acadYear),
                          semester: String(s.semester),
                          startDate: ymd(s.startDate),
                          endDate: ymd(s.endDate),
                          exams: s.examPeriods.map((e) => ({ label: e.label, startDate: ymd(e.startDate), endDate: ymd(e.endDate) })),
                        })
                      }
                    >
                      แก้ไข
                    </button>
                    <button className="btn-secondary" aria-expanded={blockOpen === s.id} onClick={() => setBlockOpen(blockOpen === s.id ? null : s.id)}>
                      Block course
                    </button>
                    <button className="btn-secondary" onClick={() => remove(s)}>ลบ</button>
                  </div>
                </div>

                <div className="text-body-small text-ink-muted border-t border-line pt-3 space-y-1">
                  <p>
                    คาบเรียนในระบบ {s._count.classSessions} คาบ/สัปดาห์
                    {s.lastSyncAt && ` · ซิงก์ล่าสุด ${new Date(s.lastSyncAt).toLocaleString("th-TH")}`}
                  </p>
                  {r && (
                    <>
                      {!!r.blockCourses && <p>คาบ Block course ที่จำกัดช่วงวันที่ {r.blockCourses} คาบ</p>}
                      {r.skipped > 0 && <p>ข้ามแถวที่ข้อมูลไม่ครบ {r.skipped} แถว</p>}
                      {r.capacityFilled.length > 0 && <p>เติมความจุจาก ENROLLSEAT: {r.capacityFilled.join(", ")}</p>}
                      {r.unmatched.length > 0 && (
                        <p className="text-error">
                          ROOMCODE ที่หาห้องไม่เจอ: {r.unmatched.map((u) => `${u.roomCode} (${u.rows})`).join(", ")}
                        </p>
                      )}
                      {r.conflicts.length > 0 && (
                        <div className="text-error">
                          <p>การจองที่ชนกับคาบเรียนใหม่ {r.conflicts.length} รายการ (แจ้งผู้ดูแลห้องทางอีเมลแล้ว):</p>
                          <ul className="list-disc ml-5">
                            {r.conflicts.map((c) => (
                              <li key={c.bookingId}>
                                {c.title} — {new Date(c.startTime).toLocaleString("th-TH")} ชนกับ {c.courseCode} sec {c.section}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {blockOpen === s.id && (
                  <div className="border-t border-line pt-3">
                    <h3 className="text-title-medium mb-2">Block course</h3>
                    <BlockCourses semesterId={s.id} />
                  </div>
                )}
              </section>
            );
          })
        )}
      </main>
    </div>
  );
}
