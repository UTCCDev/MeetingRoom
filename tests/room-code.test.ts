import { describe, expect, it } from "vitest";
import { defaultRequiresPresidentApproval } from "@/lib/room-code";

describe("defaultRequiresPresidentApproval", () => {
  it("ห้องไทรทอง by name", () => expect(defaultRequiresPresidentApproval({ name: "ห้องไทรทอง", code: "E030401" })).toBe(true));
  it("building 24 floor 08 by code", () => expect(defaultRequiresPresidentApproval({ name: "x", code: "M240801" })).toBe(true));
  it("other floor of building 24", () => expect(defaultRequiresPresidentApproval({ name: "x", code: "M240901" })).toBe(false));
  it("floor 08 of another building", () => expect(defaultRequiresPresidentApproval({ name: "x", code: "M230801" })).toBe(false));
  it("no code", () => expect(defaultRequiresPresidentApproval({ name: "x", code: null })).toBe(false));
});

import { buildRoomCode, ROOM_CODE_PATTERN, ROOM_TYPE_LABELS } from "@/lib/room-code";

describe("classroom type C", () => {
  it("builds C code", () => expect(buildRoomCode("CLASSROOM" as any, "21", "4", "1")).toBe("C210401"));
  it("pattern accepts C", () => expect(ROOM_CODE_PATTERN.test("C070008")).toBe(true));
  it("label", () => expect((ROOM_TYPE_LABELS as any).CLASSROOM).toBe("ห้องเรียน (C)"));
});
