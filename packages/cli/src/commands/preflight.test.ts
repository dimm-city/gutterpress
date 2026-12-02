import { describe, expect, test, spyOn } from "bun:test";
import { runCommand } from "citty";
import * as validationExecMod from "../lib/validation-exec.ts";
import type { ValidationExecutionArgs } from "../lib/validation-exec.ts";
import preflightCommand, { buildPreflightPayload, toPreflightMarkdown } from "./preflight";
import type { ValidationExecutionResult } from "../index.ts";

function makeExecution(overrides: Partial<ValidationExecutionResult> = {}): ValidationExecutionResult {
  return {
    config: {} as any,
    targets: [],
    context: {
      config: {} as any,
      inputDir: "/tmp/input",
      outputDir: "/tmp/output",
      pdfPath: "/tmp/book.pdf",
    },
    runnerOptions: {},
    tools: {
      available: ["qpdf"],
      missing: [],
      skippedChecks: [],
      toolToChecks: new Map(),
    },
    report: {
      results: [],
      suppressed: [],
      errors: [],
      warnings: [],
      infos: [],
      passed: ["pdf.structure.qpdf"],
      summary: {
        total: 1,
        errors: 0,
        warnings: 0,
        infos: 0,
        passed: 1,
      },
    },
    ...overrides,
  };
}

describe("preflight payload", () => {
  test("status is GO when no issues", () => {
    const payload = buildPreflightPayload(makeExecution());
    expect(payload.status).toBe("GO");
  });

  test("status is NO-GO when errors exist", () => {
    const execution = makeExecution({
      report: {
        results: [{ checkId: "x", severity: "error", message: "bad" }],
        suppressed: [],
        errors: [{ checkId: "x", severity: "error", message: "bad" }],
        warnings: [],
        infos: [],
        passed: [],
        summary: { total: 1, errors: 1, warnings: 0, infos: 0, passed: 0 },
      },
    });
    const payload = buildPreflightPayload(execution);
    expect(payload.status).toBe("NO-GO");
  });

  test("dtrpg required check skip produces NO-GO", () => {
    const execution = makeExecution({
      targets: ["dtrpg"],
      tools: {
        available: [],
        missing: ["qpdf"],
        skippedChecks: ["pdf.structure.qpdf"],
        toolToChecks: new Map([["qpdf", ["pdf.structure.qpdf"]]]),
      },
      report: {
        results: [],
        suppressed: [],
        errors: [],
        warnings: [],
        infos: [],
        passed: [],
        summary: { total: 4, errors: 0, warnings: 0, infos: 0, passed: 0 },
      },
    });

    const payload = buildPreflightPayload(execution);
    expect(payload.status).toBe("NO-GO");
    expect(payload.requiredChecks.find((c) => c.id === "pdf.structure.qpdf")?.status).toBe("skipped");
  });

  test("required checks are listed per target; a target-tagged failure only marks its own target", () => {
    const failure = {
      checkId: "pdf.print.pdfx-markers",
      severity: "error" as const,
      message: "no PDF/X markers",
      target: "dtrpg",
    };
    const execution = makeExecution({
      targets: ["dtrpg", "itch"],
      report: {
        results: [failure],
        suppressed: [],
        errors: [failure],
        warnings: [],
        infos: [],
        passed: [
          "pdf.structure.qpdf",
          "pdf.print.embedded-fonts",
          "pdf.print.pdfx-metadata",
          "pdf.print.safe-margins",
        ],
        summary: { total: 5, errors: 1, warnings: 0, infos: 0, passed: 4 },
      },
    });

    const rows = buildPreflightPayload(execution).requiredChecks;
    expect(rows.filter((r) => r.target === "dtrpg")).toHaveLength(5);
    expect(
      rows.find((r) => r.target === "dtrpg" && r.id === "pdf.print.pdfx-markers")?.status
    ).toBe("fail");
    // itch never requires PDF/X markers, so the dtrpg-tagged failure must not
    // bleed into its rows — both of its required checks passed.
    const itchRows = rows.filter((r) => r.target === "itch");
    expect(itchRows.map((r) => r.id).sort()).toEqual([
      "pdf.print.embedded-fonts",
      "pdf.structure.qpdf",
    ]);
    expect(itchRows.every((r) => r.status === "pass")).toBe(true);
  });

  test("markdown output includes status, targets, and summary", () => {
    const payload = buildPreflightPayload(makeExecution());
    const markdown = toPreflightMarkdown(payload);
    expect(markdown).toContain("# gutterpress preflight");
    expect(markdown).toContain("Status: **GO**");
    expect(markdown).toContain("- Targets: none");
  });
});

describe("preflight command — source directory", () => {
  async function inputFor(rawArgs: string[]): Promise<string | undefined> {
    let captured: ValidationExecutionArgs | undefined;
    const spy = spyOn(validationExecMod, "executeValidation").mockImplementation((async (
      args: ValidationExecutionArgs,
    ) => {
      captured = args;
      return undefined;
    }) as unknown as typeof validationExecMod.executeValidation);
    try {
      await runCommand(preflightCommand, { rawArgs });
    } finally {
      spy.mockRestore();
    }
    return captured?.input;
  }

  test("no dir and no --input means cwd, so a bare preflight reads the book it runs in", async () => {
    expect(await inputFor(["--pdf", "./book.pdf"])).toBe(".");
  });

  test("the positional dir, then --input, still win", async () => {
    expect(await inputFor(["./my-book", "--pdf", "./book.pdf"])).toBe("./my-book");
    expect(await inputFor(["./my-book", "--pdf", "./book.pdf", "--input", "./flag"])).toBe("./flag");
  });
});
