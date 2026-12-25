"use client";

import { useEffect } from "react";
import { formatDate, formatRange } from "@/lib/format";
import type { ClassDetail } from "@/lib/room-blocks";

type Block = { kind?: "class" | "exam" | "closure"; title?: string | null; startTime: string; endTime: string; classes?: ClassDetail[] };

const HEAD: Record<string, { icon: string; label: string }> = {
  class: { icon: "school", label: "คาบเรียน" },
  exam: { icon: "edit_note", label: "ช่วงสอบ" },
  closure: { icon: "construction", label: "ปิดปรับปรุง" },
};

const row = (icon: string, text: React.ReactNode) => (
  <p className="flex items-start gap-2 text-body-medium text-ink">
    <span className="icon icon--20 text-ink-subtle mt-0.5" aria-hidden="true">{icon}</span>
    <span>{text}</span>
  </p>
);

/** Read-only popup for class periods, exam days and repair closures on the room calendar. */
export function BlockDetailDialog({ block, onClose }: { block: Block | null; onClose: () => void }) {
  useEffect(() => {
    if (!block) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [block, onClose]);

  if (!block?.kind) return null;
  const head = HEAD[block.kind];
  // Exam days and closures cover whole days; show the date only.
  const when = block.kind === "class" ? `${formatDate(block.startTime)} · ${formatRange(block.startTime, block.endTime)}` : formatDate(block.startTime);

  return (
    <div className="fixed inset-0 bg-ink/50 flex items-center justify-center z-50 px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="block-detail-title"
        className="relative bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="icon-button absolute top-3 right-3" onClick={onClose} aria-label="ปิด" autoFocus>
          <span className="icon icon--24" aria-hidden="true">close</span>
        </button>
        <div className="pr-10 space-y-3">
          <h2 id="block-detail-title" className="flex items-center gap-2 text-title-large text-ink">
            <span className="icon icon--24 text-primary" aria-hidden="true">{head.icon}</span>
            {head.label}
          </h2>
          {row("schedule", when)}

          {block.kind === "class" && block.classes?.length ? (
            <ul className="space-y-3">
              {block.classes.map((c) => (
                <li key={`${c.courseCode}-${c.section}`} className="border-t border-line pt-3 space-y-1">
                  <p className="text-title-medium text-ink">
                    {c.courseCode} กลุ่ม {c.section}
                  </p>
                  {c.courseName && <p className="text-body-medium text-ink-muted">{c.courseName}</p>}
                  {c.instructor && row("person", c.instructor)}
                  {c.facultyName && row("account_balance", c.facultyName)}
                  {c.enrollSeat != null && row("groups", `ผู้ลงทะเบียน ${c.enrollSeat} คน`)}
                </li>
              ))}
            </ul>
          ) : (
            block.title && row("info", block.title)
          )}
          <p className="text-body-small text-ink-subtle">ข้อมูลจากระบบ ไม่ใช่การจองห้อง จึงยกเลิกหรือแก้ไขจากหน้านี้ไม่ได้</p>
        </div>
        <div className="flex justify-end mt-4">
          <button type="button" className="btn-secondary" onClick={onClose}>ปิด</button>
        </div>
      </div>
    </div>
  );
}
