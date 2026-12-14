import { describe, expect, it } from "vitest";
import type { Organization, Plan, ReportElement, Timeline } from "@planning/shared";
import { defaultTitle, elementChoices, elementLabel, insertIndex, placeElement } from "./elements";

const sources = {
  plans: [{ id: "p1", name: "Contract" } as Plan],
  wbsProjects: [],
  timelines: [
    { id: "t1", name: "Roadmap" },
    { id: "t2", name: "Phase 2" },
  ] as Timeline[],
  activityNetworks: [],
  productViews: [],
  organizations: [{ id: "o1", name: "Project team" } as Organization],
};

describe("elementChoices", () => {
  it("offers one element per kind of content, with the source as a setting", () => {
    const groups = elementChoices(sources);
    expect(groups.map((g) => [g.title, g.choices.map((c) => c.label)])).toEqual([
      ["Text and pictures", ["Heading", "Text", "Picture"]],
      ["Pages", ["Index", "Page break", "Header and footer", "No front page"]],
      [
        "Project content",
        ["Plan", "WBS", "Work packages", "Timeline", "Activity network", "Organization chart"],
      ],
      ["Lists", ["Task list", "WBS list", "Product list", "Member list", "Organization list"]],
      [
        "Project metrics",
        ["Project statistics", "WBS size", "Task size", "Product size", "Resource size"],
      ],
    ]);
    const [plan, wbs, workPackages, timeline] = groups[2]!.choices.map((c) => c.create("e1")) as [
      ReportElement,
      ReportElement,
      ReportElement,
      ReportElement,
    ];
    // The only plan is chosen; with several timelines, or no WBS, none is.
    expect(plan).toMatchObject({ id: "e1", kind: "plan", planId: "p1" });
    expect(defaultTitle(plan, sources)).toBe("Plan: Contract");
    expect(wbs).toMatchObject({ kind: "wbsGraph", wbsProjectId: null, dependencies: false });
    expect(workPackages).toMatchObject({ kind: "workPackages", wbsProjectId: null });
    expect(defaultTitle(workPackages, sources)).toBe("Work packages");
    expect(timeline).toMatchObject({ timelineId: null });
    expect(defaultTitle(timeline, sources)).toBe("Timeline");
    const chart = groups[2]!.choices.at(-1)!.create("e2");
    expect(chart).toMatchObject({ kind: "orgChart", organizationId: "o1", caption: "" });
    expect(defaultTitle(chart, sources)).toBe("Organization: Project team");
    const list = groups[3]!.choices.at(-1)!.create("e3");
    expect(defaultTitle(list, sources)).toBe("Organization list: Project team");
  });
});

describe("elementLabel", () => {
  it("is the heading, or what the element is", () => {
    const label = (e: Partial<ReportElement>) =>
      elementLabel({ id: "e", title: "", ...e } as ReportElement, sources);
    expect(label({ kind: "heading", title: "Status" })).toBe("Status");
    expect(label({ kind: "heading" })).toBe("Heading");
    expect(label({ kind: "text", text: "" })).toBe("Text");
    expect(label({ kind: "text", text: `${"word ".repeat(30)}\nmore` })).toMatch(
      /^Text: word .*word…$/,
    );
    expect(label({ kind: "picture", caption: "" })).toBe("Picture");
    expect(label({ kind: "picture", caption: "The site" })).toBe("Picture: The site");
    expect(label({ kind: "pageBreak", size: null, orientation: null })).toBe("Page break");
    expect(label({ kind: "pageBreak", size: "A3", orientation: "portrait" })).toBe(
      "Page break: A3 portrait",
    );
    expect(label({ kind: "headerFooter", size: null, orientation: "portrait" })).toBe(
      "Header and footer: portrait",
    );
  });
});

describe("insertIndex", () => {
  it("counts the items above the pointer", () => {
    expect(insertIndex([], 50)).toBe(0);
    expect(insertIndex([10, 30, 50], 5)).toBe(0);
    expect(insertIndex([10, 30, 50], 35)).toBe(2);
    expect(insertIndex([10, 30, 50], 99)).toBe(3);
  });
});

describe("placeElement", () => {
  const el = (id: string): ReportElement => ({ id, title: "", kind: "wbsList", wbsProjectId: "w" });
  const ids = (list: ReportElement[]) => list.map((e) => e.id).join("");
  const abc = [el("a"), el("b"), el("c")];
  it("inserts a new element", () => {
    expect(ids(placeElement(abc, el("x"), 0))).toBe("xabc");
    expect(ids(placeElement(abc, el("x"), 3))).toBe("abcx");
  });
  it("moves an element to the gap it is dropped in", () => {
    expect(ids(placeElement(abc, abc[0]!, 2))).toBe("bac");
    expect(ids(placeElement(abc, abc[0]!, 3))).toBe("bca");
    expect(ids(placeElement(abc, abc[2]!, 1))).toBe("acb");
    expect(ids(placeElement(abc, abc[1]!, 1))).toBe("abc");
    expect(ids(placeElement(abc, abc[1]!, 2))).toBe("abc");
  });
});
