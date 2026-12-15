import { describe, expect, it } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { planClassrooms } = require("../scripts/classroom-plan.js");

const loc = { "21401": { building: 21, floor: 4 }, "71008": { building: 7, floor: 0 }, "73021": { building: 7, floor: 0 },
  "1205A": { building: 12, floor: 0 }, "1205B": { building: 12, floor: 0 } };
const r = (roomNumber: string, detail = "Open", capacity: number | null = 50) => ({ roomNumber, detail, capacity });
const byNo = (rows: any[]) => Object.fromEntries(planClassrooms(rows, loc, new Set()).map((p: any) => [p.registrarRoomCode, p]));

describe("planClassrooms", () => {
  it("2-2-2 code from located rooms", () => {
    const p = byNo([r("21401"), r("71008"), r("73021")]);
    expect(p["21401"].code).toBe("C210401");
    expect(p["71008"].code).toBe("C070008");
    expect(p["73021"].code).toBe("C070021");
  });
  it("letter suffix gets running number, name keeps letter", () => {
    const p = byNo([r("1205A"), r("1205B")]);
    expect([p["1205A"].code, p["1205B"].code]).toEqual(["C120005", "C120006"]);
    expect(p["1205B"]).toMatchObject({ name: "1205B", running: true });
  });
  it("running number skips codes already taken", () => {
    const out = planClassrooms([r("1205A")], loc, new Set(["C120005"]));
    expect(out[0].code).toBe("C120006");
  });
  it("unlocated rooms are derived; building ≤ 24 rule", () => {
    const p = byNo([r("9002"), r("10401"), r("24801")]);
    expect(p["9002"]).toMatchObject({ code: "C090002", derived: true });
    expect(p["10401"].code).toBe("C100401");
    expect(p["24801"].code).toBe("C240801");
  });
  it("7x0xx/7x1xx rooms (building 7 wings) use the 3rd digit as floor", () => {
    const p = byNo([r("71010"), r("71102"), r("71203")]);
    expect([p["71010"].code, p["71102"].code, p["71203"].code]).toEqual(["C070010", "C070102", "C070203"]);
  });
  it("Close → inactive; blank detail → active; blank capacity → 0", () => {
    const p = byNo([r("7501", "Close", 42), r("1301", "", null)]);
    expect(p["7501"].status).toBe(false);
    expect(p["1301"]).toMatchObject({ status: true, capacity: 0 });
  });
});
