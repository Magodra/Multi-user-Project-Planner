import { describe, expect, it } from "vitest";
import { progressText, rollUpProgress, wbsProgress } from "./progress.js";

describe("progress", () => {
  it("weighs parts by their size", () => {
    expect(
      rollUpProgress([
        { progress: 100, weight: 3 },
        { progress: 0, weight: 1 },
      ]),
    ).toBe(75);
    expect(
      rollUpProgress([
        { progress: 50, weight: 2 },
        { progress: 100, weight: 0 },
      ]),
    ).toBe(50);
  });

  it("weighs every part the same when none has a size, and has none without parts", () => {
    expect(
      rollUpProgress([
        { progress: 100, weight: 0 },
        { progress: 0, weight: 0 },
      ]),
    ).toBe(50);
    expect(rollUpProgress([])).toBeNull();
    expect(
      rollUpProgress([
        { progress: 100, weight: 1 },
        { progress: 0, weight: 2 },
      ]),
    ).toBe(33.3);
  });

  it("averages the work packages of a WBS", () => {
    expect(
      wbsProgress([
        { isWorkPackage: true, progress: 100 },
        { isWorkPackage: false, progress: 100 },
        { isWorkPackage: true, progress: null },
      ]),
    ).toBe(50);
    expect(progressText(33.3)).toBe("33%");
    expect(progressText(null)).toBe("–");
  });
});
