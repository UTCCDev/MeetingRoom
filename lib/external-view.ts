type Person = { id: string; name: string };

type FullBooking = {
  id: string;
  title: string;
  description: string | null;
  startTime: Date;
  endTime: Date;
  status: string;
  attendees: number;
  createdAt: Date;
  room: { id: string; code: string | null; name: string; description: string | null; capacity: number };
  user: Person;
  bookedFor: Person | null;
  department: { id: string; name: string } | null;
};

/** Staff sometimes type email addresses into a booking's text; partners don't get to see those. */
export const hideEmails = <T extends string | null>(text: T): T =>
  (text && text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[ซ่อนอีเมล]")) as T;

const person = (p: Person | null) => (p ? { id: p.id, name: p.name } : null);

/**
 * What an EXTERNAL user may see of a booking. Lists the fields to send, so a column added later
 * stays hidden until someone adds it here. Null for rejected/cancelled bookings, which aren't on the schedule.
 */
export function externalBookingView(b: FullBooking) {
  if (b.status !== "PENDING" && b.status !== "APPROVED") return null;
  return {
    id: b.id,
    title: hideEmails(b.title),
    description: hideEmails(b.description),
    startTime: b.startTime,
    endTime: b.endTime,
    status: b.status,
    attendees: b.attendees,
    createdAt: b.createdAt,
    room: { id: b.room.id, code: b.room.code, name: b.room.name, description: b.room.description, capacity: b.room.capacity },
    user: person(b.user),
    bookedFor: person(b.bookedFor),
    department: b.department && { id: b.department.id, name: b.department.name },
  };
}
