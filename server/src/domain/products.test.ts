import { describe, expect, it } from "vitest";
import type { Product, ProductLink, ProductUse } from "@planning/shared";
import { ValidationError } from "./errors.js";
import {
  assertConfigurationOf,
  assertNoDuplicateLink,
  buildConfigurations,
  removedConfigurationIds,
  summarizeProduct,
  taskFinish,
} from "./products.js";

const product = {
  id: "p1",
  title: "Design report",
  configurations: [
    { id: "a", identifier: "Rev A" },
    { id: "b", identifier: "Rev B" },
  ],
} as Product;

const link = (
  id: string,
  direction: "INPUT" | "OUTPUT",
  configurationId: string | null,
  target: { taskId?: string; wbsElementId?: string },
) =>
  ({
    id,
    productId: "p1",
    configurationId,
    direction,
    taskId: target.taskId ?? null,
    wbsElementId: target.wbsElementId ?? null,
  }) as ProductLink;

const taskUse = (l: ProductLink, finish: string, name = l.taskId!): ProductUse => ({
  link: l,
  target: {
    kind: "task",
    taskId: l.taskId!,
    projectId: "pr",
    planId: "plan",
    planName: "Plan",
    taskNumber: 1,
    name,
    finish,
  },
});
const elementUse = (l: ProductLink, title: string): ProductUse => ({
  link: l,
  target: { kind: "wbsElement", elementId: l.wbsElementId!, title, isWorkPackage: true, codes: [] },
});

describe("buildConfigurations", () => {
  it("keeps the ids of existing identifiers and gives new ones an id", () => {
    let n = 0;
    const list = buildConfigurations(
      [
        { id: "a", identifier: " Rev A1 " },
        { identifier: "Rev C", description: "final" },
      ],
      product.configurations,
      () => `new${++n}`,
    );
    expect(list).toEqual([
      { id: "a", identifier: "Rev A1" },
      { id: "new1", identifier: "Rev C", description: "final" },
    ]);
    expect(removedConfigurationIds(product.configurations, list)).toEqual(new Set(["b"]));
  });

  it("refuses empty, duplicate (ignoring case) and unknown identifiers", () => {
    const id = () => "x";
    expect(() => buildConfigurations([{ identifier: "  " }], [], id)).toThrow(ValidationError);
    expect(() =>
      buildConfigurations([{ identifier: "Rev A" }, { identifier: "rev a" }], [], id),
    ).toThrow(/used twice/);
    expect(() => buildConfigurations([{ id: "zz", identifier: "Q" }], [], id)).toThrow(
      /Unknown configuration/,
    );
  });
});

describe("link rules", () => {
  it("accepts the product's own configurations or none", () => {
    expect(() => assertConfigurationOf(product, "a")).not.toThrow();
    expect(() => assertConfigurationOf(product, null)).not.toThrow();
    expect(() => assertConfigurationOf(product, "other")).toThrow(ValidationError);
  });

  it("refuses the same link twice, but not the same product in another direction", () => {
    const existing = [link("l1", "OUTPUT", "a", { taskId: "t1" })];
    expect(() =>
      assertNoDuplicateLink(existing, link("l2", "OUTPUT", "a", { taskId: "t1" })),
    ).toThrow(/already linked/);
    expect(() =>
      assertNoDuplicateLink(existing, link("l2", "INPUT", "a", { taskId: "t1" })),
    ).not.toThrow();
    // Updating the link itself is no duplicate.
    expect(() =>
      assertNoDuplicateLink(existing, link("l1", "OUTPUT", "a", { taskId: "t1" })),
    ).not.toThrow();
  });
});

describe("taskFinish", () => {
  it("is the last instant of a task and the date of a milestone", () => {
    expect(taskFinish({ end: "2026-01-10T00:00:00.000Z", duration: 5 })).toBe(
      "2026-01-09T23:59:59.999Z",
    );
    expect(taskFinish({ end: "2026-01-10T00:00:00.000Z", duration: 0 })).toBe(
      "2026-01-10T00:00:00.000Z",
    );
  });
});

describe("summarizeProduct", () => {
  it("dates a configuration by the end of the task producing it", () => {
    const lines = summarizeProduct(product, [
      taskUse(link("l1", "OUTPUT", "a", { taskId: "t1" }), "2026-02-01T00:00:00.000Z"),
      elementUse(link("l2", "INPUT", "a", { wbsElementId: "e1" }), "Review"),
    ]);
    expect(lines.map((l) => l.configuration?.identifier)).toEqual(["Rev A", "Rev B"]);
    const [revA, revB] = lines;
    expect(revA).toMatchObject({
      createdFrom: "2026-02-01T00:00:00.000Z",
      createdTo: "2026-02-01T00:00:00.000Z",
      multipleOutputTasks: false,
    });
    expect(revA!.inputs.map((u) => u.link.id)).toEqual(["l2"]);
    expect(revB).toMatchObject({ createdFrom: null, createdTo: null, outputs: [], inputs: [] });
  });

  it("flags a configuration produced by several tasks and spans their end dates", () => {
    const [revA] = summarizeProduct(product, [
      taskUse(link("l1", "OUTPUT", "a", { taskId: "t1" }), "2026-03-01T00:00:00.000Z"),
      taskUse(link("l2", "OUTPUT", "a", { taskId: "t2" }), "2026-02-01T00:00:00.000Z"),
      // A WBS element producing it has no date and does not count.
      elementUse(link("l3", "OUTPUT", "a", { wbsElementId: "e1" }), "Design"),
    ]);
    expect(revA).toMatchObject({
      createdFrom: "2026-02-01T00:00:00.000Z",
      createdTo: "2026-03-01T00:00:00.000Z",
      multipleOutputTasks: true,
    });
    expect(revA!.outputs.map((u) => u.link.id)).toEqual(["l2", "l1", "l3"]);
  });

  it("adds a line for uses without a configuration only when there are some", () => {
    expect(summarizeProduct(product, [])).toHaveLength(2);
    const lines = summarizeProduct(product, [
      elementUse(link("l1", "INPUT", null, { wbsElementId: "e1" }), "Design"),
    ]);
    expect(lines).toHaveLength(3);
    expect(lines[2]!.configuration).toBeNull();
  });
});
