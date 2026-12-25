import Link from "next/link";
import ScheduleView from "@/app/components/ScheduleView";

// Open without login for housekeeping staff; the web server limits it to the campus network.
export default function SchedulePage() {
  return (
    <div className="min-h-screen bg-canvas">
      {/* Standalone page: shared by link with staff who have no account, so no app menu. */}
      <header className="bg-white border-b border-line">
        <div className="max-w-[120rem] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center gap-3">
          <span className="icon-tile bg-primary text-on-primary" aria-hidden="true">
            <span className="icon icon--20 icon--filled">calendar_view_day</span>
          </span>
          <h1 className="text-title-large text-primary">สรุปการใช้ห้อง</h1>
          <Link href="/manual#schedule" className="btn-secondary btn--s ml-auto">
            <span className="icon icon--20" aria-hidden="true">menu_book</span>
            <span className="hidden sm:inline">คู่มือ</span>
          </Link>
          <Link href="/" className="btn-secondary btn--s">
            <span className="icon icon--20" aria-hidden="true">home</span>
            หน้าแรก
          </Link>
        </div>
      </header>

      <ScheduleView
        endpoint="/api/schedule"
        intro="ตรวจดูว่าห้องถูกใช้งานตรงตามการจองหรือไม่ เลือกอาคารและชั้นที่รับผิดชอบ ระบบจะจำตัวเลือกไว้ในเครื่องนี้"
      />
    </div>
  );
}
