import { describe, expect, it } from "vitest";
import { initials } from "./userPicture";

describe("initials", () => {
  it("uses the first and the last name", () => {
    expect(initials("Priya Nair")).toBe("PN");
    expect(initials("  ada  maria lund ")).toBe("AL");
  });
  it("handles one word and an empty name", () => {
    expect(initials("admin")).toBe("A");
    expect(initials(" ")).toBe("");
  });
});
