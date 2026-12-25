"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSession } from "next-auth/react";
import AppHeader from "@/app/components/AppHeader";

type Role = "USER" | "ROOM_ADMIN" | "SYSTEM_ADMIN" | "EXTERNAL";

interface Topic {
  id: string;
  icon: string;
  title: string;
  /** Where to do it. */
  href?: string;
  /** Screenshot of the page, from public/manual. */
  img?: string;
  steps: string[];
  tip?: string;
  warn?: string;
}

interface Section {
  key: string;
  label: string;
  /** Roles that see this section. */
  roles: Role[];
  topics: Topic[];
}

/**
 * Success flows only, short on purpose: one card per task, a few steps each.
 * Each role sees only its own sections (a USER never sees admin tasks).
 */
const SECTIONS: Section[] = [
  {
    key: "user",
    label: "การจองห้อง",
    roles: ["USER", "ROOM_ADMIN", "SYSTEM_ADMIN"],
    topics: [
      {
        id: "login",
        img: "/manual/login.png",
        icon: "login",
        title: "เข้าสู่ระบบ",
        steps: [
          "กด “เข้าสู่ระบบ” แล้วกด “เข้าสู่ระบบด้วย Microsoft 365”",
          "ใช้บัญชี @utcc.ac.th ของคุณ ระบบจะพากลับมาหน้าที่เปิดไว้",
        ],
        tip: "ดูห้องและเวลาว่างได้โดยไม่ต้องเข้าสู่ระบบ แต่ต้องเข้าสู่ระบบก่อนจอง",
      },
      {
        id: "search",
        img: "/manual/rooms.png",
        icon: "search",
        title: "ค้นหาห้องที่ว่าง",
        href: "/rooms",
        steps: [
          "ไปที่เมนู “ค้นหาห้อง”",
          "เลือก “วันที่” “ตั้งแต่” และ “ถึง” เพื่อดูเฉพาะห้องที่ว่างในช่วงนั้น",
          "กรองเพิ่มด้วย “ที่นั่งขั้นต่ำ” “ประเภทห้อง” หรือพิมพ์ชื่อห้อง/อาคาร",
          "กด “จองช่วงเวลานี้” บนการ์ดห้อง ระบบจะกรอกวันเวลาให้",
        ],
      },
      {
        id: "book",
        img: "/manual/book-self.png",
        icon: "event_available",
        title: "จองห้องใช้เอง",
        steps: [
          "ในหน้าห้อง เลือกวันที่ต้องการใช้ห้อง เลือกเวลาเริ่มต้น และเวลาสิ้นสุด",
          "กรอก “ชื่อเรื่องการประชุม” ให้สื่อความ เช่น “ประชุมแผนการดำเนินงาน”",
          "“จองสำหรับหน่วยงาน” ไม่ต้องเปลี่ยน ระบบเลือกหน่วยงานของคุณไว้ให้แล้ว (กรอบสีส้มในภาพ)",
          "กรอก “จำนวนผู้เข้าร่วม” (ไม่เกินความจุห้อง) แล้วกด “ส่งคำขอจอง”",
        ],
        tip: "ถ้าขึ้น “จองสำเร็จ อนุมัติอัตโนมัติ” ใช้ห้องได้เลย ถ้าขึ้น “รอการอนุมัติ” ระบบจะแจ้งผลทางกระดิ่งและอีเมล",
      },
      {
        id: "book-for",
        img: "/manual/book-other.png",
        icon: "group_add",
        title: "จองห้องให้หน่วยงานอื่น",
        steps: [
          "ในหน้าห้อง เลือกวันที่ต้องการใช้ห้อง เลือกเวลาเริ่มต้น และเวลาสิ้นสุด",
          "กรอก “ชื่อเรื่องการประชุม” ให้สื่อความ เช่น “ประชุมแผนการดำเนินงาน”",
          "ที่ “จองสำหรับหน่วยงาน” เปลี่ยนเป็นหน่วยงานที่จะใช้ห้อง (พิมพ์ค้นหาชื่อหน่วยงานได้)",
          "ช่อง “ผู้ประสานงาน” จะปรากฏขึ้น พิมพ์ชื่อหรืออีเมลของคนในหน่วยงานนั้นที่ดูแลการประชุม แล้วเลือกจากรายชื่อ",
          "กรอก “จำนวนผู้เข้าร่วม” (ไม่เกินความจุห้อง) แล้วกด “ส่งคำขอจอง”",
        ],
        tip: "การจองจะแสดงชื่อคุณเป็น “ผู้จอง” และชื่อผู้ประสานงานเป็นคนใช้ห้อง ผู้ประสานงานได้รับแจ้งเตือน เห็นการจองใน “การจองของฉัน” และยกเลิกเองได้",
      },
      {
        id: "my",
        img: "/manual/my-bookings.png",
        icon: "event_note",
        title: "ดูการจองของฉัน",
        href: "/my-bookings",
        steps: [
          "ไปที่เมนู “การจองของฉัน”",
          "แท็บ “กำลังจะมาถึง” คือรายการถัดไป แท็บ “ประวัติ” คือรายการที่ผ่านมา",
          "แท็บ “การจองของหน่วยงาน” ดูการจองของทั้งหน่วยงาน",
        ],
      },
      {
        id: "cancel",
        img: "/manual/my-bookings.png",
        icon: "event_busy",
        title: "ยกเลิกการจอง",
        href: "/my-bookings",
        steps: [
          "ใน “การจองของฉัน” กด “ยกเลิกการจอง” ที่รายการนั้น",
          "กด “ยกเลิกการจอง” อีกครั้งเพื่อยืนยัน",
        ],
        tip: "ระบบไม่มีการแก้ไขการจอง ถ้าต้องการเปลี่ยนวันเวลา ให้ยกเลิกแล้วจองใหม่",
      },
      {
        id: "notif",
        img: "/manual/notifications.png",
        icon: "notifications",
        title: "ดูการแจ้งเตือน",
        steps: ["กดไอคอนกระดิ่งมุมขวาบน เพื่อดูผลอนุมัติ ปฏิเสธ (พร้อมเหตุผล) และการเตือนก่อนเวลาประชุม"],
      },
      {
        id: "schedule",
        img: "/manual/schedule.png",
        icon: "calendar_view_day",
        title: "ดูสรุปการใช้ห้องรายวัน",
        href: "/bookings-schedule",
        steps: [
          "ไปที่เมนู “สรุปการใช้ห้อง”",
          "เลือก “วันที่” “อาคาร” และ “ชั้น” ระบบจะจำตัวเลือกไว้ในเครื่องนี้",
          "คลิกหัวข้อการจองเพื่อดูรายละเอียด",
        ],
      },
    ],
  },
  {
    key: "external",
    label: "ดูตารางการจอง",
    roles: ["EXTERNAL"],
    topics: [
      {
        id: "external-login",
        icon: "login",
        title: "เข้าสู่ระบบด้วยรหัสทางอีเมล",
        steps: [
          "ที่หน้าเข้าสู่ระบบ กรอกอีเมลที่ได้รับเชิญในช่อง “ล็อกอินด้วยอีเมล แบบรหัสผ่านใช้ครั้งเดียว” แล้วกด “เข้าสู่ระบบ”",
          "เปิดอีเมล นำรหัส 6 หลักมากรอก แล้วกด “เข้าสู่ระบบ”",
        ],
        tip: "รหัสใช้ได้ครั้งเดียวภายใน 10 นาที ถ้าไม่พบอีเมล ให้ดูในโฟลเดอร์จดหมายขยะ",
      },
      {
        id: "external-schedule",
        icon: "calendar_view_day",
        title: "ดูตารางและรายละเอียดการจอง",
        href: "/bookings-schedule",
        steps: [
          "ไปที่เมนู “สรุปการใช้ห้อง”",
          "เลือก “วันที่” “อาคาร” และ “ชั้น”",
          "คลิกหัวข้อการจองเพื่อดูรายละเอียด",
        ],
        tip: "บัญชีนี้ดูข้อมูลได้อย่างเดียว ถ้าต้องการจองห้อง ให้ติดต่อผู้ประสานงานของมหาวิทยาลัย",
      },
    ],
  },
  {
    key: "approver",
    label: "อนุมัติและรายงาน",
    roles: ["ROOM_ADMIN", "SYSTEM_ADMIN"],
    topics: [
      {
        id: "approve",
        img: "/manual/pending-approvals.png",
        icon: "fact_check",
        title: "อนุมัติคำขอจอง",
        href: "/admin/pending-approvals",
        steps: [
          "ไปที่เมนู “อนุมัติการจอง”",
          "ใส่ “หมายเหตุการอนุมัติ” ได้ถ้าต้องการ",
          "กด “อนุมัติ” (กด “เลิกทำ” ได้ภายใน 5 วินาที)",
        ],
        tip: "อนุมัติจากกระดิ่งแจ้งเตือนได้ทันทีเช่นกัน เมื่ออนุมัติ ระบบส่งอีเมลถึงผู้จองและลงปฏิทินจอหน้าห้องให้",
      },
      {
        id: "approve-many",
        img: "/manual/pending-approvals.png",
        icon: "done_all",
        title: "อนุมัติหลายรายการพร้อมกัน",
        href: "/admin/pending-approvals",
        steps: ["ติ๊กรายการที่ต้องการ หรือ “เลือกทั้งหมด”", "กด “อนุมัติที่เลือก” แล้วยืนยัน"],
      },
      {
        id: "reject",
        img: "/manual/pending-approvals.png",
        icon: "block",
        title: "ปฏิเสธคำขอจอง",
        href: "/admin/pending-approvals",
        steps: ["กด “ปฏิเสธ”", "กรอก “เหตุผลในการปฏิเสธ”", "กด “ยืนยันการปฏิเสธ”"],
        tip: "ผู้จองจะได้รับอีเมลพร้อมเหตุผล",
      },
      {
        id: "history",
        img: "/manual/admin-bookings.png",
        icon: "history",
        title: "ดูประวัติ / ยกเลิกแทนผู้จอง",
        href: "/admin/bookings",
        steps: [
          "ไปที่เมนู “ประวัติการจอง” แล้วกรองตามวันที่ ห้อง หรือสถานะ",
          "ถ้าต้องยกเลิกแทนผู้จอง กด “ยกเลิกการจอง” แล้วยืนยัน",
        ],
      },
      {
        id: "report",
        img: "/manual/reports.png",
        icon: "bar_chart",
        title: "ออกรายงานการใช้ห้อง",
        href: "/admin/reports",
        steps: ["ไปที่เมนู “รายงานการใช้ห้อง”", "เลือกช่วงวันที่", "กด “ดาวน์โหลด CSV” เพื่อเปิดใน Excel"],
      },
    ],
  },
  {
    key: "room-admin",
    label: "ห้องที่ฉันดูแล",
    roles: ["ROOM_ADMIN"],
    topics: [
      {
        id: "edit-my-room",
        img: "/manual/my-rooms.png",
        icon: "edit_square",
        title: "แก้ไขข้อมูลห้อง",
        href: "/admin/my-rooms",
        steps: [
          "ไปที่เมนู “ห้องของฉัน” กด “แก้ไขห้อง”",
          "แก้ชื่อ ที่นั่ง ราคา รายละเอียด อุปกรณ์ หรือรูปห้อง",
          "กด “บันทึกการเปลี่ยนแปลง”",
        ],
        tip: "การเปิด/ปิดห้องให้ติดต่อผู้ดูแลระบบ",
      },
    ],
  },
  {
    key: "system",
    label: "ผู้ดูแลระบบ",
    roles: ["SYSTEM_ADMIN"],
    topics: [
      {
        id: "dashboard",
        img: "/manual/dashboard.png",
        icon: "monitoring",
        title: "ดูภาพรวมระบบ",
        href: "/admin/dashboard",
        steps: ["ไปที่เมนู “แดชบอร์ด” เพื่อดูจำนวนห้อง ผู้ใช้ การจอง และห้องที่ใช้มากที่สุด"],
      },
      {
        id: "user",
        img: "/manual/users.png",
        icon: "person_add",
        title: "เพิ่ม / แก้ไขผู้ใช้",
        href: "/admin/users",
        steps: [
          "ไปที่เมนู “ผู้ใช้” กด “เพิ่มผู้ใช้ใหม่” หรือไอคอนแก้ไข",
          "กรอกชื่อ อีเมล เลือก “บทบาท” และ “แผนก”",
          "ติ๊กสิทธิ์พิเศษถ้าต้องการ: “จองแล้วอนุมัติทันที” หรือ “อนุมัติแทนอธิการฯ”",
          "กด “สร้างผู้ใช้” หรือ “บันทึก”",
        ],
        tip: "ปิดบัญชีได้โดยเอาติ๊ก “เปิดใช้งานบัญชี” ออก",
      },
      {
        id: "dept",
        img: "/manual/departments.png",
        icon: "apartment",
        title: "จัดการแผนก",
        href: "/admin/departments",
        steps: [
          "ไปที่เมนู “แผนก” กรอก “ชื่อแผนกใหม่” แล้วกด “เพิ่มแผนก”",
          "เปลี่ยนชื่อด้วย “เปลี่ยนชื่อ” หรือลบด้วย “ลบ” (ลบได้เมื่อไม่มีผู้ใช้ในแผนก)",
        ],
      },
      {
        id: "room",
        img: "/manual/admin-rooms.png",
        icon: "add_business",
        title: "เพิ่ม / แก้ไขห้อง",
        href: "/admin/rooms",
        steps: [
          "ไปที่เมนู “จัดการห้อง” กด “เพิ่มห้องใหม่” หรือ “แก้ไข”",
          "กรอกชื่อ ที่นั่ง ราคา อาคาร ชั้น ประเภท เลขห้อง (รหัสห้องสร้างให้อัตโนมัติ)",
          "เลือก “ผู้ดูแลห้อง” และ “ผู้อนุมัติเพิ่มเติม” ถ้ามี",
          "เลือก “การอนุมัติการจอง”: “ต้องได้รับการอนุมัติ” หรือ “จองได้ทันที”",
          "กด “สร้างห้อง” หรือ “บันทึก”",
        ],
        tip: "ห้องพิเศษ ให้ติ๊ก “ต้องให้อธิการฯ อนุมัติ” ใส่ “อีเมลปฏิทินห้อง” เพื่อให้การจองขึ้นที่จอหน้าห้อง",
      },
      {
        id: "room-toggle",
        img: "/manual/admin-rooms.png",
        icon: "toggle_on",
        title: "เปิด / ปิดห้อง",
        href: "/admin/rooms",
        steps: ["กดสวิตช์ “เปิดให้จอง” บนการ์ดห้อง ห้องที่ปิดจะไม่แสดงในหน้าค้นหา"],
      },
      {
        id: "import",
        img: "/manual/admin-rooms.png",
        icon: "upload_file",
        title: "นำเข้าห้องจาก Excel",
        href: "/admin/rooms",
        steps: [
          "กด “นำเข้าจาก Excel” คัดลอกข้อมูลจาก Excel (รวมแถวหัวตาราง) มาวาง หรือ “เลือกไฟล์ CSV”",
          "กด “ตรวจสอบข้อมูล” แล้วดูตัวอย่าง",
          "ติ๊กยืนยัน แล้วกด “ลบห้องเดิมและนำเข้า”",
        ],
        warn: "การนำเข้าจะลบห้องเดิมและการจองทั้งหมด ย้อนกลับไม่ได้",
      },
    ],
  },
];

const ROLE_NAMES: Record<Role, string> = { USER: "ผู้ใช้ทั่วไป", ROOM_ADMIN: "ผู้ดูแลห้อง", SYSTEM_ADMIN: "ผู้ดูแลระบบ", EXTERNAL: "ผู้ใช้" };

/** Print-only copy of the manual (Export PDF): cover, contents, then every section for the role. */
function PrintManual({ sections, role }: { sections: Section[]; role: Role }) {
  const today = new Date().toLocaleDateString("th-TH", { year: "numeric", month: "long", day: "numeric" });
  // Number figures once per distinct screenshot, so repeated pages say "ดูภาพที่ n".
  const figOf = new Map<string, number>();
  let fig = 0;
  return (
    <div id="manual-print">
      <style>{`
        #manual-print { display: none; }
        @media print {
          @page {
            size: A4; margin: 20mm 16mm 18mm;
            @top-left { content: "คู่มือการใช้งาน ระบบจองห้องประชุม"; font: 300 11pt "DB Heavent", sans-serif; color: #6b6f86; }
            @top-right { content: "สำหรับ${ROLE_NAMES[role]}"; font: 300 11pt "DB Heavent", sans-serif; color: #6b6f86; }
            @bottom-right { content: counter(page) " / " counter(pages); font: 500 11pt "DB Heavent", sans-serif; color: #2E3192; }
          }
          @page cover { margin: 0; @top-left { content: none; } @top-right { content: none; } @bottom-right { content: none; } }
          html, body { background: #fff !important; }
          body { padding-left: 0 !important; margin: 0 !important; }
          body > *:not(#manual-print) { display: none !important; }
          #manual-print { display: block; color: #1c1d2b; font-family: "DB Heavent", "Noto Sans Thai", sans-serif; font-weight: 300; font-size: 16pt; line-height: 1.35; }
          #manual-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
          #manual-print b, #manual-print h1, #manual-print h2, #manual-print h3 { font-weight: 500; }

          .pm-cover { page: cover; height: 297mm; width: 210mm; position: relative; overflow: hidden; background: #2E3192; color: #fff; break-after: page; }
          .pm-cover__photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .18; }
          .pm-cover__shield { position: absolute; right: -40mm; bottom: -30mm; width: 170mm; opacity: .1; }
          .pm-cover__body { position: absolute; left: 22mm; right: 22mm; top: 30mm; bottom: 26mm; display: flex; flex-direction: column; }
          .pm-cover__logo { height: 26mm; width: auto; align-self: flex-start; }
          .pm-cover__title { margin: auto 0 0; font-size: 54pt; line-height: 1; }
          .pm-cover__sub { margin: 4mm 0 0; font-size: 22pt; opacity: .85; }
          .pm-cover__role { margin-top: 10mm; align-self: flex-start; background: #fff; color: #2E3192; border-radius: 999px; padding: 2mm 7mm; font-size: 18pt; font-weight: 500; }
          .pm-cover__meta { margin-top: 16mm; padding-top: 5mm; border-top: 1px solid rgba(255,255,255,.3); font-size: 13pt; opacity: .8; display: flex; justify-content: space-between; }

          .pm-toc { break-after: page; }
          .pm-h1 { font-size: 30pt; color: #2E3192; margin: 0 0 6mm; padding-bottom: 3mm; border-bottom: 2px solid #2E3192; }
          .pm-toc__sec { margin: 0 0 5mm; }
          .pm-toc__sec > b { display: flex; gap: 3mm; align-items: center; font-size: 19pt; color: #2E3192; }
          .pm-num { display: inline-flex; align-items: center; justify-content: center; width: 9mm; height: 9mm; border-radius: 2mm; background: #2E3192; color: #fff; font-size: 14pt; font-weight: 500; flex: none; }
          .pm-toc ol { list-style: none; margin: 2mm 0 0 12mm; padding: 0; columns: 2; column-gap: 8mm; }
          .pm-toc li { font-size: 15pt; padding: .6mm 0; break-inside: avoid; }
          .pm-toc li span { color: #6b6f86; margin-right: 2mm; }
          .pm-help { margin-top: 8mm; padding: 4mm 5mm; border-radius: 3mm; background: #E8E9F6; font-size: 14pt; }

          .pm-sec { break-before: page; }
          .pm-sec__head { display: flex; align-items: center; gap: 4mm; background: #2E3192; color: #fff; border-radius: 3mm; padding: 5mm 6mm; margin-bottom: 7mm; }
          .pm-sec__head .pm-num { background: #fff; color: #2E3192; width: 12mm; height: 12mm; font-size: 20pt; }
          .pm-sec__head h2 { margin: 0; font-size: 26pt; line-height: 1.1; }
          .pm-sec__head p { margin: 0; font-size: 13pt; opacity: .8; }

          .pm-topic { margin-bottom: 8mm; }
          .pm-topic h3 { break-after: avoid; }
          .pm-steps, .pm-note, .pm-fig { break-inside: avoid; }
          .pm-steps { break-before: avoid; }
          .pm-topic h3 { display: flex; align-items: center; gap: 3mm; margin: 0 0 3mm; font-size: 20pt; color: #1c1d2b; }
          .pm-topic h3 .pm-tag { font-size: 13pt; font-weight: 500; color: #2E3192; background: #E8E9F6; border-radius: 1.5mm; padding: .3mm 2.5mm; }
          .pm-topic h3 .icon { color: #2E3192; font-size: 22pt; }
          .pm-steps { list-style: none; margin: 0; padding: 0; }
          .pm-steps li { display: flex; gap: 3mm; align-items: flex-start; margin: 0 0 1.8mm; }
          .pm-steps li > span { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 6.5mm; height: 6.5mm; margin-top: .6mm; border-radius: 50%; background: #2E3192; color: #fff; font-size: 12pt; font-weight: 500; }
          .pm-note { display: flex; gap: 2.5mm; margin: 3mm 0 0; padding: 2.5mm 4mm; border-radius: 2mm; font-size: 14pt; border-left: 1.2mm solid; }
          .pm-note .icon { font-size: 18pt; }
          .pm-note--tip { background: #E8E9F6; border-color: #2E3192; }
          .pm-note--warn { background: #fdecec; border-color: #c62828; color: #8e1b1b; }
          .pm-fig { margin: 4mm 0 0; }
          .pm-fig img { display: block; width: auto; max-width: 74%; max-height: 105mm; margin: 0 auto; border: 1px solid #d9dbe8; border-radius: 2mm; }
          .pm-fig figcaption { margin-top: 1.5mm; font-size: 12.5pt; color: #6b6f86; text-align: center; }
          .pm-see { margin: 2mm 0 0; font-size: 13pt; color: #6b6f86; }
        }
      `}</style>

      <section className="pm-cover">
        <img className="pm-cover__photo" src="/brand/utcc-campus.jpg" alt="" />
        <img className="pm-cover__shield" src="/brand/graphic/UTCC_Shield_StrokeL_White.svg" alt="" />
        <div className="pm-cover__body">
          <img className="pm-cover__logo" src="/brand/utcc-meetingroom-white.svg" alt="UTCC Meeting Room" />
          <h1 className="pm-cover__title">คู่มือการใช้งาน</h1>
          <p className="pm-cover__sub">ระบบจองห้องประชุม มหาวิทยาลัยหอการค้าไทย</p>
          <span className="pm-cover__role">สำหรับ{ROLE_NAMES[role]}</span>
          <div className="pm-cover__meta">
            <span>{sections.reduce((n, s) => n + s.topics.length, 0)} หัวข้อ · {sections.length} หมวด</span>
            <span>ฉบับวันที่ {today}</span>
          </div>
        </div>
      </section>

      <section className="pm-toc">
        <h1 className="pm-h1">สารบัญ</h1>
        {sections.map((s, si) => (
          <div key={s.key} className="pm-toc__sec">
            <b><span className="pm-num">{si + 1}</span>{s.label}</b>
            <ol>
              {s.topics.map((t, ti) => (
                <li key={t.id}><span>{si + 1}.{ti + 1}</span>{t.title}</li>
              ))}
            </ol>
          </div>
        ))}
        <p className="pm-help">
          <b>อ่านคู่มือนี้อย่างไร</b> · แต่ละหัวข้อคือ 1 งาน ทำตามขั้นตอนที่มีตัวเลขกำกับ ข้อความในเครื่องหมาย “ ” คือชื่อปุ่มหรือเมนูบนหน้าจอ
          ดูคู่มือฉบับออนไลน์ได้ที่เมนู “คู่มือการใช้งาน” ในระบบ
        </p>
      </section>

      {sections.map((s, si) => (
        <section key={s.key} className="pm-sec">
          <header className="pm-sec__head">
            <span className="pm-num">{si + 1}</span>
            <div>
              <h2>{s.label}</h2>
              <p>{s.topics.length} หัวข้อ</p>
            </div>
          </header>
          {s.topics.map((t, ti) => {
            let figure: React.ReactNode = null;
            if (t.img) {
              const seen = figOf.get(t.img);
              if (seen) figure = <p className="pm-see">ภาพประกอบ: ดูภาพที่ {seen}</p>;
              else {
                figOf.set(t.img, ++fig);
                figure = (
                  <figure className="pm-fig">
                    <img src={t.img} alt="" />
                    <figcaption>ภาพที่ {fig} หน้าจอ{t.title}</figcaption>
                  </figure>
                );
              }
            }
            return (
              <article key={t.id} className="pm-topic">
                <h3>
                  <span className="pm-tag">{si + 1}.{ti + 1}</span>
                  <span className="icon" aria-hidden="true">{t.icon}</span>
                  {t.title}
                </h3>
                <ol className="pm-steps">
                  {t.steps.map((st, j) => (
                    <li key={j}><span>{j + 1}</span><div>{st}</div></li>
                  ))}
                </ol>
                {t.tip && (
                  <p className="pm-note pm-note--tip"><span className="icon" aria-hidden="true">lightbulb</span><span>{t.tip}</span></p>
                )}
                {t.warn && (
                  <p className="pm-note pm-note--warn"><span className="icon" aria-hidden="true">warning</span><span><b>คำเตือน</b> {t.warn}</span></p>
                )}
                {figure}
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}

export default function ManualPage() {
  const { data: session, status } = useSession();
  const role = ((session?.user as any)?.role as Role | undefined) ?? "USER";
  const sections = useMemo(() => SECTIONS.filter((s) => s.roles.includes(role)), [role]);
  const [tab, setTab] = useState(sections[0]?.key);
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);


  useEffect(() => {
    if (!sections.some((s) => s.key === tab)) setTab(sections[0]?.key);
  }, [sections, tab]);

  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setZoom(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);

  const q = query.trim().toLowerCase();
  const visible = q
    ? sections.flatMap((s) => s.topics).filter((t) => (t.title + t.steps.join(" ") + (t.tip ?? "")).toLowerCase().includes(q))
    : sections.find((s) => s.key === tab)?.topics ?? [];

  // Scrollspy: the topic whose top last passed the upper third of the screen is the current one.
  const [current, setCurrent] = useState<string | null>(null);
  const visibleKey = visible.map((t) => t.id).join(",");
  useEffect(() => {
    const ids = visibleKey ? visibleKey.split(",") : [];
    const update = () => {
      const line = window.innerHeight / 3;
      let active = ids[0] ?? null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) active = id;
      }
      // At the very bottom the last topics can't reach the line: pick the last one.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) active = ids[ids.length - 1] ?? active;
      setCurrent(active);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [visibleKey]);

  return (
    <div className="min-h-screen bg-canvas">
      <AppHeader title="คู่มือการใช้งาน" breadcrumbs={[{ label: "คู่มือการใช้งาน" }]} />

      <div className="max-w-[120rem] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          {sections.length > 1 ? (
            <div className="flex w-full sm:w-auto max-w-full overflow-x-auto border-b border-line [scrollbar-width:none]" role="tablist">
              {sections.map((s) => (
                <button
                  key={s.key}
                  role="tab"
                  aria-selected={!q && tab === s.key}
                  onClick={(e) => {
                    e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
                    setTab(s.key);
                    setQuery("");
                  }}
                  className={`flex flex-none items-center gap-2 px-3 sm:px-4 h-12 whitespace-nowrap text-title-small border-b-[3px] transition-colors ${
                    !q && tab === s.key ? "border-primary text-primary" : "border-transparent text-ink-subtle hover:text-ink"
                  }`}
                >
                  {s.label}
                  <span className={`tabular-nums ${!q && tab === s.key ? "badge-primary" : "badge-neutral"}`}>{s.topics.length}</span>
                </button>
              ))}
            </div>
          ) : (
            <span />
          )}
          <div className="w-full sm:w-auto flex gap-2">
            <div className="flex-1 sm:w-80">
            <label htmlFor="manual-q" className="sr-only">ค้นหาในคู่มือ</label>
            <input
              id="manual-q"
              className="input-field"
              placeholder="อยากทำอะไร? เช่น ยกเลิก, อนุมัติ"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            </div>
            {/* Pre-built PDF for this role (the print layout below, built by scripts/manual-screenshots/pdf.js). */}
            {role !== "EXTERNAL" && <a href="/api/manual/pdf" download className="btn-secondary flex-none" title={`ดาวน์โหลดคู่มือ${ROLE_NAMES[role]}เป็น PDF`}>
              <span className="icon icon--20" aria-hidden="true">download</span>
              <span className="hidden sm:inline">ดาวน์โหลด PDF</span>
            </a>}
          </div>
        </div>

        {status !== "loading" && !session && (
          <p className="flex items-center gap-2 card__body mb-4">
            <span className="icon icon--20 text-ink-subtle" aria-hidden="true">info</span>
            เข้าสู่ระบบเพื่อดูคู่มือตามสิทธิ์ของคุณ
          </p>
        )}

        <div className="grid lg:grid-cols-[240px_1fr] gap-6 items-start">
          {/* Jump list: every task in this tab at a glance. */}
          <nav className="card hidden lg:block sticky top-6" aria-label="หัวข้อในคู่มือ">
            <p className="text-label-large text-ink-subtle mb-2">หัวข้อ</p>
            <ul className="flex flex-col gap-1">
              {visible.map((t) => (
                <li key={t.id}>
                  <a
                    href={`#${t.id}`}
                    aria-current={current === t.id ? "location" : undefined}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-sm text-body-medium border-l-[3px] transition-colors ${
                      current === t.id
                        ? "border-primary bg-primary-container text-on-primary-container"
                        : "border-transparent text-ink-muted hover:bg-canvas hover:text-primary"
                    }`}
                  >
                    <span className={`icon icon--20 ${current === t.id ? "icon--filled" : ""}`} aria-hidden="true">{t.icon}</span>
                    {t.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="space-y-4 min-w-0">
            {visible.length === 0 && <p className="card text-ink-subtle">ไม่พบหัวข้อที่ค้นหา</p>}
            {visible.map((t, i) => {
              // Topics on the same page share a screenshot: show it once.
              const showImg = t.img && t.img !== visible[i - 1]?.img;
              return (
                <section key={t.id} id={t.id} className="card scroll-mt-24">
                  <div className="flex items-center gap-3">
                    <span className="icon-tile bg-primary-container text-on-primary-container" aria-hidden="true">
                      <span className="icon icon--20">{t.icon}</span>
                    </span>
                    <h2 className="text-title-large text-ink flex-1">{t.title}</h2>
                    {t.href && (
                      <Link href={t.href} className="btn-secondary btn--s">
                        ไปที่หน้านี้
                        <span className="icon icon--20" aria-hidden="true">arrow_forward</span>
                      </Link>
                    )}
                  </div>

                  <div className={`mt-4 grid gap-5 ${showImg ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" : ""}`}>
                    <div>
                      <ol className="space-y-3">
                        {t.steps.map((s, j) => (
                          <li key={j} className="flex gap-3 text-body-large text-ink">
                            <span className="flex-none inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary text-on-primary text-label-large tabular-nums">
                              {j + 1}
                            </span>
                            <span className="pt-0.5">{s}</span>
                          </li>
                        ))}
                      </ol>
                      {t.tip && (
                        <p className="mt-4 flex gap-2 rounded-md bg-primary-container/40 p-3 text-body-medium text-ink-muted">
                          <span className="icon icon--20 text-primary flex-none" aria-hidden="true">lightbulb</span>
                          {t.tip}
                        </p>
                      )}
                      {t.warn && (
                        <p className="mt-4 flex gap-2 rounded-md bg-red-50 p-3 text-body-medium text-red-700">
                          <span className="icon icon--20 flex-none" aria-hidden="true">warning</span>
                          {t.warn}
                        </p>
                      )}
                    </div>
                    {showImg && (
                      <button
                        type="button"
                        onClick={() => setZoom(t.img!)}
                        className="block rounded-md overflow-hidden border border-line shadow-sm hover:shadow-md transition-shadow cursor-zoom-in"
                        aria-label={`ขยายภาพ ${t.title}`}
                      >
                        <img src={t.img} alt={`ภาพหน้าจอ ${t.title}`} loading="lazy" className="w-full h-auto max-h-[420px] object-contain bg-white" />
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </div>

      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 cursor-zoom-out" onClick={() => setZoom(null)}>
          <img src={zoom} alt="" className="max-w-full max-h-full rounded-md shadow-2xl" />
        </div>
      )}
      {mounted && createPortal(<PrintManual sections={sections} role={role} />, document.body)}
    </div>
  );
}
