import { describe, expect, it } from "vitest";
import { dependencyLabel } from "./wbsDependencyLabel.js";

describe("dependencyLabel", () => {
  it("shows the type and a non-zero lag", () => {
    expect(dependencyLabel({ linkType: "FS" })).toBe("FS");
    expect(dependencyLabel({ linkType: "SS", lagValue: 2, lagUnit: "d" })).toBe("SS+2d");
    expect(dependencyLabel({ linkType: "FS", lagValue: -1, lagUnit: "w" })).toBe("FS-1w");
  });
});
