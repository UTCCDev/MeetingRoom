// Block courses (modules): registrar lists them for the whole semester, the faculty sends
// the real dates in its own spreadsheet. The admin pastes rows from that sheet here.

export type CourseRange = { courseCode: string; section: number | null; startDate: string; endDate: string }; // YYYY-MM-DD
export type ParsedPaste = { ranges: CourseRange[]; errors: { line: number; text: string; error: string }[] };

const THAI_MONTHS: [RegExp, number][] = [
  [/^(มกราคม|ม\.ค\.?)$/, 1],
  [/^(กุมภาพันธ์|ก\.พ\.?)$/, 2],
  [/^(มีนาคม|มี\.ค\.?)$/, 3],
  [/^(เมษายน|เม\.ย\.?)$/, 4],
  [/^(พฤษภาคม|พ\.ค\.?)$/, 5],
  [/^(มิถุนายน|มิ\.ย\.?)$/, 6],
  [/^(กรกฎาคม|ก\.ค\.?)$/, 7],
  [/^(สิงหาคม|ส\.ค\.?)$/, 8],
  [/^(กันยายน|ก\.ย\.?)$/, 9],
  [/^(ตุลาคม|ต\.ค\.?)$/, 10],
  [/^(พฤศจิกายน|พ\.ย\.?)$/, 11],
  [/^(ธันวาคม|ธ\.ค\.?)$/, 12],
];

const fullYear = (y: number) => {
  if (y < 100) y += 2500; // "70" = 2570
  return y > 2400 ? y - 543 : y; // Buddhist era
};

const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
};

/** "12 มกราคม 2570", "12 ม.ค. 70", "12/1/2570", "2027-01-12" → "2027-01-12". */
export function parseDateCell(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (m) return iso(fullYear(+m[3]), +m[2], +m[1]);
  m = /^(\d{1,2}) ?(\S+?) ?(\d{2}|\d{4})$/.exec(t);
  if (m) {
    const month = THAI_MONTHS.find(([re]) => re.test(m![2]))?.[1];
    if (month) return iso(fullYear(+m[3]), month, +m[1]);
  }
  return null;
}

const COURSE_CODE = /^[A-Z]{2,4}\d{3,5}$/;

/**
 * Pasted spreadsheet rows (tab-separated) → course date ranges. Works on whole rows from any
 * faculty's sheet: the course code is the first cell that looks like one, the section the first
 * whole number after it, the dates the first two date cells. Rows without dates (repeated
 * weekday rows of the same course) are skipped silently.
 */
export function parseBlockCoursePaste(text: string): ParsedPaste {
  const byKey = new Map<string, CourseRange>();
  const errors: ParsedPaste["errors"] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const cells = line.split("\t").map((c) => c.trim());
    const codeAt = cells.findIndex((c) => COURSE_CODE.test(c.toUpperCase()));
    const dates = cells.map(parseDateCell).filter((d): d is string => !!d);
    if (codeAt < 0) {
      if (dates.length) errors.push({ line: i + 1, text: line, error: "ไม่พบรหัสวิชา" });
      return;
    }
    if (dates.length === 0) return;
    if (dates.length < 2) return void errors.push({ line: i + 1, text: line, error: "ต้องมีทั้งวันเริ่มและวันสิ้นสุด" });
    const [startDate, endDate] = dates;
    if (endDate < startDate) return void errors.push({ line: i + 1, text: line, error: "วันสิ้นสุดก่อนวันเริ่ม" });
    const sectionCell = cells.slice(codeAt + 1).find((c) => /^\d{1,3}$/.test(c));
    const range = { courseCode: cells[codeAt].toUpperCase(), section: sectionCell ? Number(sectionCell) : null, startDate, endDate };
    byKey.set(`${range.courseCode}|${range.section}`, range);
  });
  return { ranges: [...byKey.values()], errors };
}

/** The range for a session: an exact section match wins over an all-sections range. */
export function findCourseRange<T extends { courseCode: string; section: number | null }>(
  ranges: T[],
  courseCode: string,
  section: number
): T | undefined {
  return (
    ranges.find((r) => r.courseCode === courseCode && r.section === section) ??
    ranges.find((r) => r.courseCode === courseCode && r.section == null)
  );
}
