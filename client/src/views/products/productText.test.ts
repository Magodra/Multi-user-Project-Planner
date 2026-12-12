import { describe, expect, it } from "vitest";
import type { ConfigurationSummary, ProductUse } from "@planning/shared";
import { createdText, filterText, outputTaskCount, sameFilter, targetText } from "./productText";

const taskUse = (taskId: string, finish: string) =>
  ({
    link: {},
    target: {
      kind: "task",
      taskId,
      projectId: "p",
      planId: "plan",
      planName: "Contract",
      taskNumber: 4,
      name: "Design",
      finish,
    },
  }) as unknown as ProductUse;

const line = (outputs: ProductUse[], from: string | null, to: string | null) =>
  ({
    configuration: null,
    outputs,
    inputs: [],
    createdFrom: from,
    createdTo: to,
    multipleOutputTasks: false,
  }) as ConfigurationSummary;

describe("product text", () => {
  it("shows one date, a span, or nothing", () => {
    expect(createdText(line([], null, null))).toBe("");
    expect(createdText(line([], "2026-01-09T23:59:59.999Z", "2026-01-09T23:59:59.999Z"))).toBe(
      "2026-01-09",
    );
    expect(createdText(line([], "2026-01-09T23:59:59.999Z", "2026-02-13T23:59:59.999Z"))).toBe(
      "2026-01-09 – 2026-02-13",
    );
  });

  it("counts producing tasks once each", () => {
    const uses = [
      taskUse("a", "2026-01-01T00:00:00.000Z"),
      taskUse("b", "2026-01-02T00:00:00.000Z"),
    ];
    expect(outputTaskCount(line(uses, null, null))).toBe(2);
  });

  it("names tasks and WBS elements", () => {
    expect(targetText(taskUse("a", "2026-01-01T00:00:00.000Z").target)).toBe("Contract #4 Design");
    expect(
      targetText({
        kind: "wbsElement",
        elementId: "e",
        title: "Review",
        isWorkPackage: true,
        codes: [{ wbsProjectId: "w", wbsName: "Org", code: "1.2" }],
      }),
    ).toBe("1.2 Review");
  });

  it("describes and compares filters", () => {
    expect(filterText({ productTypes: [], sources: [] })).toBe("All products");
    expect(filterText({ productTypes: ["DOCUMENT", "DRAWING"], sources: ["GFI"] })).toBe(
      "Document, Drawing · GFI",
    );
    expect(
      sameFilter(
        { productTypes: ["PART", "DOCUMENT"], sources: ["gfi"] },
        { productTypes: ["DOCUMENT", "PART"], sources: ["GFI"] },
      ),
    ).toBe(true);
    expect(
      sameFilter({ productTypes: [], sources: [] }, { productTypes: ["PART"], sources: [] }),
    ).toBe(false);
  });
});
