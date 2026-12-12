import { registerCheck } from "../registry";
import type { Check, CheckContext, CheckResult } from "../types";
import { finding, inspectionFailed } from "../policy";
import { loadPdf, getPageSize } from "../../lib/pdf-inspect";

const check: Check = {
  id: "pdf.print.page-size",
  name: "Page Size",
  description: "Validates PDF page dimensions match expected size from config",
  category: "pdf",
  phase: "post-build",
  async run(ctx: CheckContext): Promise<CheckResult[]> {
    if (!ctx.pdfPath) return [];

    const doc = await loadPdf(ctx.pdfPath);
    if (!doc) {
      return [
        inspectionFailed(check.id, "Could not parse PDF page size.", {
          file: ctx.pdfPath,
        }),
      ];
    }

    // Every page, not just the first: a PDF exported as spreads has a single
    // first page and double-width pages after it (#565).
    const { width, height, tolerance } = ctx.config.page;
    const wrong: Array<{ n: number; w: number; h: number }> = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const size = getPageSize(await doc.getPage(n));
      if (Math.abs(size.w - width) >= tolerance || Math.abs(size.h - height) >= tolerance) {
        wrong.push({ n, w: size.w, h: size.h });
      }
    }
    const first = wrong[0];
    if (!first) return [];

    const spreads =
      Math.abs(first.w - 2 * width) < tolerance && Math.abs(first.h - height) < tolerance
        ? " Twice the width: was the PDF exported as spreads instead of single pages?"
        : "";
    return [
      finding(check.id, {
        severity: "error",
        message: `Page size mismatch on ${wrong.length} page(s), first page ${first.n}: expected ~${width}x${height} pts, got ${Math.round(first.w)}x${Math.round(first.h)} pts.${spreads}`,
        file: ctx.pdfPath,
      }),
    ];
  },
};

registerCheck(check);
export default check;
