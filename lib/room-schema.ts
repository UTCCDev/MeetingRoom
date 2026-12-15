import { z } from "zod";
import { CUSTOM_AMENITY_MAX, PHOTO_SHOTS, PHOTO_URL_ERROR, isPhotoUrl } from "./room-photos";
import { ROOM_CODE_PATTERN, ROOM_TYPES, ROOM_TYPE_PREFIX, type RoomType } from "./room-code";

/** Error message when a code's prefix doesn't match the room type, else null. */
export function roomCodeMismatch(code: string | null | undefined, roomType: RoomType | undefined): string | null {
  if (!code || !roomType) return null;
  return code.startsWith(ROOM_TYPE_PREFIX[roomType]) ? null : "รหัสห้องต้องขึ้นต้นด้วยตัวย่อของประเภทห้อง";
}

/** Prisma unique-constraint error on rooms.code. */
export function isDuplicateRoomCode(error: unknown): boolean {
  const e = error as { code?: string; meta?: { target?: unknown } };
  // Target is the index name (rooms_code_key) or field list; registrarRoomCode has its own unique index.
  return e?.code === "P2002" && /(^|[^A-Za-z])code([^A-Za-z]|$)/.test(String(e.meta?.target ?? ""));
}

export const DUPLICATE_ROOM_CODE_ERROR = "รหัสห้องนี้ถูกใช้แล้ว กรุณาตรวจสอบอาคาร ชั้น และเลขห้อง";

export const roomSchema = z.object({
  roomType: z.enum(ROOM_TYPES, { errorMap: () => ({ message: "ประเภทห้องไม่ถูกต้อง" }) }).optional(),
  roomNumber: z
    .string()
    .trim()
    .regex(/^\d{1,2}$/, "เลขห้องต้องเป็นตัวเลข 1–2 หลัก")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  code: z
    .string()
    .trim()
    .regex(ROOM_CODE_PATTERN, "รหัสห้องไม่ถูกต้อง (เช่น M030401)")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  name: z.string({ required_error: "กรุณากรอกชื่อห้อง" }).trim().min(1, "กรุณากรอกชื่อห้อง").max(191, "ชื่อห้องยาวเกินไป"),
  description: z.string().trim().max(2000, "รายละเอียดยาวเกินไป").optional().nullable(),
  capacity: z.coerce
    .number({ invalid_type_error: "จำนวนที่นั่งไม่ถูกต้อง" })
    .int("จำนวนที่นั่งต้องเป็นจำนวนเต็ม")
    .min(1, "จำนวนที่นั่งต้องมากกว่า 0")
    .max(10000, "จำนวนที่นั่งมากเกินไป (สูงสุด 10,000)"),
  pricePerHour: z.coerce
    .number({ invalid_type_error: "ราคาค่าเช่าไม่ถูกต้อง" })
    .int("ราคาค่าเช่าต้องเป็นจำนวนเต็ม")
    .min(0, "ราคาค่าเช่าต้องไม่ติดลบ")
    .max(1000000, "ราคาค่าเช่าสูงเกินไป")
    .optional(),
  image: z
    .string()
    .trim()
    .max(191, "URL รูปภาพยาวเกินไป")
    .refine(isPhotoUrl, `รูปภาพ${PHOTO_URL_ERROR}`)
    .optional()
    .nullable(),
  amenities: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  // Keys are built-in shots or custom amenity names (see RoomPhotos).
  photos: z
    .record(
      z.string().trim().min(1).max(CUSTOM_AMENITY_MAX),
      z
        .string()
        .trim()
        .max(1000, "URL รูปยาวเกินไป")
        .refine(isPhotoUrl, `รูป${PHOTO_URL_ERROR}`)
        .optional()
    )
    .refine((p) => Object.keys(p).length <= PHOTO_SHOTS.length + 20, "รูปอุปกรณ์มากเกินไป")
    // Drop empty fields so cleared photos fall back to the sample.
    .transform((p) => Object.fromEntries(Object.entries(p).filter(([, url]) => url)))
    .optional(),
  // Room mailbox whose calendar feeds the display outside the room.
  calendarEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("อีเมลปฏิทินห้องไม่ถูกต้อง")
    .max(191, "อีเมลปฏิทินห้องยาวเกินไป")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  roomAdminId: z.string().min(1, "กรุณาเลือกผู้ดูแลห้อง"),
  status: z.boolean().optional(),
  // false = visible and searchable but cannot be booked.
  bookable: z.boolean().optional(),
  // ROOMCODE in the registrar timetable (e.g. "21401"); links synced classes to this room.
  registrarRoomCode: z
    .string()
    .trim()
    .max(20)
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  // Bookings need a president approver (e.g. ห้องไทรทอง). System admins only.
  requiresPresidentApproval: z.boolean().optional(),
  // Bookings approved instantly without waiting for the room admin.
  autoApprove: z.boolean().optional(),
  // Extra approvers besides the room admin (user ids).
  approverIds: z.array(z.string()).max(50).optional(),
});
