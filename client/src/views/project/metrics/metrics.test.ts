import { describe, expect, it } from "vitest";
import { moveTo } from "./metrics";

describe("moveTo", () => {
  it("gives the moved item the place of the other", () => {
    expect(moveTo(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveTo(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveTo(["a", "b"], 0, 2)).toEqual(["a", "b"]);
  });
});
