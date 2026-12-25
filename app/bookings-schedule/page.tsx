"use client";

import { useCallback, useState } from "react";
import AppHeader from "@/app/components/AppHeader";
import { BookingDetailDialog } from "@/app/components/BookingDetails";
import ScheduleView from "@/app/components/ScheduleView";

// The schedule for signed-in users, staff and EXTERNAL alike, from any network (login enforced by middleware).
export default function BookingsSchedulePage() {
  const [openId, setOpenId] = useState<string | null>(null);
  const close = useCallback(() => setOpenId(null), []);

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader title="สรุปการใช้ห้อง" breadcrumbs={[{ label: "สรุปการใช้ห้อง" }]} />
      <ScheduleView
        endpoint="/api/bookings-schedule"
        onOpenBooking={setOpenId}
        intro="เลือกวันที่ อาคาร และชั้น แล้วคลิกหัวข้อการจองเพื่อดูรายละเอียด"
      />
      <BookingDetailDialog bookingId={openId} onClose={close} />
    </div>
  );
}
