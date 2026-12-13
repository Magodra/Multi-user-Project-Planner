import { describe, expect, it } from "vitest";
import { type ReportElement, csvElementOf, fillVariables, joinCells } from "./report.types.js";
import { createReportInput } from "./schemas.js";

describe("fillVariables", () => {
  it("fills in whole names once, and leaves unknown ones", () => {
    const values = { page: "3", pages: "12", project: "$page works" };
    expect(fillVariables("Page $page of $pages, $PAGE/$pages.", values)).toBe(
      "Page 3 of 12, 3/12.",
    );
    expect(fillVariables("$project costs $5 and $cost", values)).toBe(
      "$page works costs $5 and $cost",
    );
  });
});

describe("joinCells", () => {
  it("keeps three areas, each with its own alignment", () => {
    expect(joinCells({ left: "A", center: "", right: "C" })).toEqual([
      { from: 0, to: 0, align: "left", text: "A" },
      { from: 1, to: 1, align: "center", text: "" },
      { from: 2, to: 2, align: "right", text: "C" },
    ]);
  });
  it("joins an area with $span with the next one", () => {
    expect(joinCells({ left: "Long $span", center: "title", right: "C" })).toEqual([
      { from: 0, to: 1, align: "left", text: "Long title" },
      { from: 2, to: 2, align: "right", text: "C" },
    ]);
    expect(joinCells({ left: "A", center: "$span", right: "C" })).toEqual([
      { from: 0, to: 0, align: "left", text: "A" },
      { from: 1, to: 2, align: "right", text: "C" },
    ]);
    expect(joinCells({ left: "$span", center: "Title$span", right: "" })).toEqual([
      { from: 0, to: 2, align: "center", text: "Title" },
    ]);
  });
  it("has nothing to join the last area with", () => {
    expect(joinCells({ left: "", center: "", right: "C $span" }).at(-1)).toEqual({
      from: 2,
      to: 2,
      align: "right",
      text: "C",
    });
  });
});

describe("csvElementOf", () => {
  const list = { id: "l", kind: "taskList" } as ReportElement;
  const of = (...elements: ReportElement[]) => csvElementOf({ elements })?.id ?? null;
  it("finds the only content if it is a list, whatever sets up the pages", () => {
    const page = (kind: string) => ({ id: kind, kind }) as ReportElement;
    expect(of(list)).toBe("l");
    expect(of(page("pageBreak"), page("headerFooter"), page("index"), list)).toBe("l");
    expect(of(page("noFrontPage"))).toBeNull();
    expect(of(page("text"), list)).toBeNull();
    expect(of(list, { ...list, id: "m" })).toBeNull();
  });
});

describe("report pictures", () => {
  const ok = (image: string, count = 1) =>
    createReportInput.safeParse({
      name: "R",
      elements: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, kind: "picture", image })),
    }).success;
  const jpeg = (length: number) => `data:image/jpeg;base64,${"A".repeat(length)}`;
  it("are JPEG, and limited in size, alone and together", () => {
    expect(ok(jpeg(100))).toBe(true);
    expect(ok("data:image/png;base64,AAAA")).toBe(false);
    expect(ok('data:image/jpeg;base64,AA" onerror="x')).toBe(false);
    expect(ok(jpeg(700_000))).toBe(false);
    expect(ok(jpeg(600_000), 7)).toBe(true);
    expect(ok(jpeg(600_000), 8)).toBe(false);
  });
});
