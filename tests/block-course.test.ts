import { describe, expect, it } from "vitest";
import { findCourseRange, parseBlockCoursePaste, parseDateCell } from "@/lib/block-course";

describe("parseDateCell", () => {
  it("reads Thai, slashed and ISO dates", () => {
    expect(parseDateCell("12 มกราคม 2570")).toBe("2027-01-12");
    expect(parseDateCell("5 ก.พ. 70")).toBe("2027-02-05");
    expect(parseDateCell("27/4/2570")).toBe("2027-04-27");
    expect(parseDateCell("2027-03-05")).toBe("2027-03-05");
    expect(parseDateCell("31 กุมภาพันธ์ 2570")).toBeNull();
    expect(parseDateCell("11.30 - 19.00 น.")).toBeNull();
    expect(parseDateCell("7.5")).toBeNull();
  });
});

describe("parseBlockCoursePaste", () => {
  it("takes whole rows of the digital marketing sheet and skips the repeated weekday rows", () => {
    const sheet = [
      "1T1\t1\tGE071\tภาษาอังกฤษเพื่อการสื่อสารในชีวิตประจำวัน\t1\tอังคาร\t11.30 - 19.00 น.\t7.5\t80\tห้องเรียน 1\tจัดการเรียนการสอนในรูปแบบ Module\t12 มกราคม 2570\t22 มกราคม 2570\tอาจารย์ ก",
      "\t\tGE071\tภาษาอังกฤษเพื่อการสื่อสารในชีวิตประจำวัน\t\tพฤหัสบดี\t11.30 - 19.00 น.\t7.5\t\t\t\t\t\t",
      "\t2\tBA103\tองค์การและการจัดการ\t1\tอังคาร\t11.30 - 19.00 น.\t7.5\t80\tห้องเรียน 1\tModule\t26 มกราคม 2570\t5 กุมภาพันธ์ 2570\tอาจารย์ ข",
    ].join("\n");
    expect(parseBlockCoursePaste(sheet)).toEqual({
      ranges: [
        { courseCode: "GE071", section: 1, startDate: "2027-01-12", endDate: "2027-01-22" },
        { courseCode: "BA103", section: 1, startDate: "2027-01-26", endDate: "2027-02-05" },
      ],
      errors: [],
    });
  });

  it("accepts a minimal paste without section and reports bad rows", () => {
    const r = parseBlockCoursePaste("ge071\t12/1/2570\t22/1/2570\nBL406\t5 มีนาคม 2570\nx\t1/1/2570\t2/1/2570");
    expect(r.ranges).toEqual([{ courseCode: "GE071", section: null, startDate: "2027-01-12", endDate: "2027-01-22" }]);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3]);
  });
});

describe("findCourseRange", () => {
  it("prefers the exact section over an all-sections range", () => {
    const all = { courseCode: "GE071", section: null };
    const s2 = { courseCode: "GE071", section: 2 };
    expect(findCourseRange([all, s2], "GE071", 2)).toBe(s2);
    expect(findCourseRange([all, s2], "GE071", 1)).toBe(all);
    expect(findCourseRange([all, s2], "BA103", 1)).toBeUndefined();
  });
});
