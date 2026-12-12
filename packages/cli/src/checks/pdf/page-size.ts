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

    // Page 1 is the book's size. A later page may have its own (a named
    // page's `size`), so later pages are only checked for the spreads shape:
    // an export as spreads has a single first page, then pages twice as wide
    // (DriveThru's Affinity "All Spreads" error, #565).
    const { width, height, tolerance } = ctx.config.page;
    const close = (a: number, b: number) => Math.abs(a - b) < tolerance;
    const results: CheckResult[] = [];
    const firstSize = getPageSize(await doc.getPage(1));
    if (!close(firstSize.w, width) || !close(firstSize.h, height)) {
      results.push(
        finding(check.id, {
          severity: "error",
          message: `Page size mismatch: expected ~${width}x${height} pts, got ${Math.round(firstSize.w)}x${Math.round(firstSize.h)} pts.`,
          file: ctx.pdfPath,
        })
      );
    }

    let spreads = 0;
    let firstSpread: { n: number; w: number; h: number } | undefined;
    for (let n = 2; n <= doc.numPages; n++) {
      const size = getPageSize(await doc.getPage(n));
      if (close(size.w, 2 * width) && close(size.h, height)) {
        spreads++;
        firstSpread ??= { n, w: size.w, h: size.h };
      }
    }
    if (firstSpread) {
      results.push(
        finding(check.id, {
          severity: "error",
          message: `${spreads} page(s), starting at page ${firstSpread.n}, are twice the expected width (${Math.round(firstSpread.w)}x${Math.round(firstSpread.h)} pts, expected ~${width}x${height} pts): was the PDF exported as spreads instead of single pages?`,
          file: ctx.pdfPath,
        })
      );
    }
    return results;
  },
};

registerCheck(check);
export default check;
