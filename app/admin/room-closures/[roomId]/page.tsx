"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import AppHeader from "@/app/components/AppHeader";
import { useToast } from "@/app/components/Toast";

type Booking = { id: string; title: string; startTime: string; endTime: string; attendees: number; status: string; user: { name: string } };
type Closure = { id: string; startDate: string; endDate: string; reason: string; createdBy: { name: string }; affected: Booking[] };
type Candidate = { id: string; name: string; code: string | null; capacity: number; sameApprovers: boolean };

const thaiDate = (s: string) =>
  new Date(`${s.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
const when = (b: Booking) =>
  `${new Date(b.startTime).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" })}–${new Date(b.endTime).toLocaleTimeString("th-TH", { timeStyle: "short" })}`;

async function call(url: string, method = "POST", body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "ทำรายการไม่สำเร็จ");
  return data;
}

export default function RoomClosuresPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const router = useRouter();
  const { status } = useSession();
  const toast = useToast();
  const [room, setRoom] = useState<{ name: string; code: string | null } | null>(null);
  const [closures, setClosures] = useState<Closure[]>([]);
  const [form, setForm] = useState({ startDate: "", endDate: "", reason: "" });
  const [moving, setMoving] = useState<{ booking: Booking; candidates: Candidate[] | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    call(`/api/rooms/${roomId}/closures`, "GET")
      .then((d) => {
        setRoom(d.room);
        setClosures(d.closures);
      })
      .catch((e) => toast(e.message, { type: "error" }));

  useEffect(() => {
    if (status === "unauthenticated") router.push("/auth/login");
    else if (status === "authenticated") load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast(done, { type: "success" });
      await load();
    } catch (e) {
      toast((e as Error).message, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const openMove = async (booking: Booking) => {
    setMoving({ booking, candidates: null });
    try {
      const d = await call(`/api/bookings/${booking.id}/move`, "GET");
      setMoving({ booking, candidates: d.candidates });
    } catch (e) {
      toast((e as Error).message, { type: "error" });
      setMoving(null);
    }
  };

  const title = room ? `ปิดซ่อม · ${room.name}${room.code ? ` (${room.code})` : ""}` : "ปิดซ่อม";

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader title={title} breadcrumbs={[{ label: "ปิดซ่อม" }]} />
      <main className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        <p className="text-body-medium text-ink-muted">
          ช่วงที่ปิดซ่อม ห้องยังแสดงอยู่แต่จองไม่ได้ การจองที่ทับช่วงนี้ต้องย้ายห้องหรือยกเลิก ผู้จองจะได้รับอีเมลแจ้งทุกครั้ง
        </p>

        <form
          className="card grid grid-cols-1 md:grid-cols-[auto_auto_1fr_auto] gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => call(`/api/rooms/${roomId}/closures`, "POST", form), "บันทึกการปิดซ่อมแล้ว").then(() =>
              setForm({ startDate: "", endDate: "", reason: "" })
            );
          }}
        >
          <div>
            <label htmlFor="cl-start" className="field-label">ตั้งแต่วันที่</label>
            <input id="cl-start" type="date" className="input-field" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </div>
          <div>
            <label htmlFor="cl-end" className="field-label">ถึงวันที่</label>
            <input id="cl-end" type="date" className="input-field" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </div>
          <div>
            <label htmlFor="cl-reason" className="field-label">เหตุผล</label>
            <input id="cl-reason" className="input-field" maxLength={190} placeholder="เช่น แอร์เสีย ซ่อมโปรเจคเตอร์" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </div>
          <button type="submit" className="btn-primary" disabled={busy || !form.startDate || !form.endDate || !form.reason.trim()}>
            <span className="icon icon--20" aria-hidden="true">build</span>
            ปิดซ่อม
          </button>
        </form>

        {closures.length === 0 ? (
          <p className="card text-ink-subtle">ไม่มีช่วงปิดซ่อม</p>
        ) : (
          closures.map((c) => (
            <section key={c.id} className="card space-y-3">
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex-1">
                  <h2 className="text-title-medium">
                    {thaiDate(c.startDate)} – {thaiDate(c.endDate)}
                  </h2>
                  <p className="text-body-small text-ink-muted">
                    {c.reason} · โดย {c.createdBy.name}
                  </p>
                </div>
                <button
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => run(() => call(`/api/rooms/${roomId}/closures/${c.id}/delete`), "เปิดห้องแล้ว")}
                >
                  เปิดห้อง (ยกเลิกการปิดซ่อม)
                </button>
              </div>
              {c.affected.length === 0 ? (
                <p className="text-body-small text-ink-subtle">ไม่มีการจองที่ได้รับผลกระทบ</p>
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {c.affected.map((b) => (
                    <li key={b.id} className="py-3 flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-[220px]">
                        <p className="font-medium">{b.title}</p>
                        <p className="text-body-small text-ink-muted">
                          {when(b)} · {b.user.name} · {b.attendees} คน · {b.status === "APPROVED" ? "อนุมัติแล้ว" : "รออนุมัติ"}
                        </p>
                      </div>
                      <button className="btn-tonal btn--s" disabled={busy} onClick={() => openMove(b)}>
                        <span className="icon icon--20" aria-hidden="true">move_down</span>
                        ย้ายห้อง
                      </button>
                      <button
                        className="btn-outline-error btn--s"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(`ยกเลิกการจอง "${b.title}" และแจ้งผู้จอง?`))
                            run(() => call(`/api/bookings/${b.id}/repair-cancel`), "ยกเลิกและแจ้งผู้จองแล้ว");
                        }}
                      >
                        ยกเลิก
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))
        )}

        {moving && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true" aria-label="เลือกห้องใหม่">
            <div className="card max-w-lg w-full max-h-[80vh] overflow-auto space-y-3">
              <h2 className="text-title-medium">ย้าย "{moving.booking.title}"</h2>
              <p className="text-body-small text-ink-muted">{when(moving.booking)} · {moving.booking.attendees} คน</p>
              {moving.candidates === null ? (
                <p className="text-ink-subtle">กำลังหาห้องว่าง...</p>
              ) : moving.candidates.length === 0 ? (
                <p className="text-ink-subtle">ไม่มีห้องที่ว่างและจุคนพอในช่วงเวลานี้</p>
              ) : (
                <ul className="divide-y divide-line">
                  {moving.candidates.map((r) => (
                    <li key={r.id} className="py-2 flex items-center gap-3">
                      <div className="flex-1">
                        <p>{r.name}{r.code ? ` (${r.code})` : ""}</p>
                        <p className="text-body-small text-ink-subtle">
                          {r.capacity > 0 ? `${r.capacity} ที่นั่ง` : "ยังไม่ระบุความจุ"}
                          {!r.sameApprovers && " · ต้องรอผู้ดูแลห้องใหม่อนุมัติ"}
                        </p>
                      </div>
                      <button
                        className="btn-primary btn--s"
                        disabled={busy}
                        onClick={() =>
                          run(() => call(`/api/bookings/${moving.booking.id}/move`, "POST", { roomId: r.id }), `ย้ายไป ${r.name} แล้ว`).then(() =>
                            setMoving(null)
                          )
                        }
                      >
                        ย้ายไปห้องนี้
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex justify-end">
                <button className="btn-secondary" onClick={() => setMoving(null)}>ปิด</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
