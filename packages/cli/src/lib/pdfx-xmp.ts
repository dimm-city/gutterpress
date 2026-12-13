/**
 * The XMP packet of a PDF/X file: what it calls itself, where a reader that
 * looks for XMP will find it.
 *
 * PDF/X-1a and PDF/X-3 name their version in the Info dictionary, and
 * Ghostscript writes it there. Adobe's applications also write it as XMP, and
 * Ghostscript will not write XMP into a PDF 1.3 file, nor leave a stream of
 * our own uncompressed. So the packet is appended as an incremental update:
 * the file Ghostscript wrote stays as it is, byte for byte, and this runs last
 * (`pdfx-jpeg.ts` reads the one cross-reference table Ghostscript wrote).
 *
 * It holds only what the Info dictionary's PDF/X entries hold. Title, author
 * and dates stay in one place, so there is nothing to keep in step.
 */
import { open } from "node:fs/promises";

import { pdfxNames } from "./ghostscript";

type PdfxFlavor = Parameters<typeof pdfxNames>[0];

/** The packet, as latin1: its marker is the three bytes of a UTF-8 byte-order mark. */
function packet(flavor: PdfxFlavor): string {
  const { version, conformance } = pdfxNames(flavor);
  return `<?xpacket begin="\xef\xbb\xbf" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdf:Trapped>False</pdf:Trapped>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/">
   <pdfx:GTS_PDFXVersion>${version}</pdfx:GTS_PDFXVersion>${
     conformance ? `\n   <pdfx:GTS_PDFXConformance>${conformance}</pdfx:GTS_PDFXConformance>` : ""
   }
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="r"?>`;
}

/** Append the XMP packet to the PDF/X file Ghostscript wrote at `pdfPath`. */
export async function addPdfxXmp(pdfPath: string, flavor: PdfxFlavor): Promise<void> {
  const file = await open(pdfPath, "r+");
  try {
    const { size } = await file.stat();
    const read = async (start: number, end: number) =>
      (await file.read(Buffer.alloc(end - start), 0, end - start, start)).buffer.toString("latin1");

    const xref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(await read(Math.max(0, size - 64), size))?.[1]);
    const table = Number.isInteger(xref) ? await read(xref, size) : "";
    const trailer = /trailer\s*(<<.*>>)\s*startxref/s.exec(table)?.[1] ?? "";
    const count = Number(/\/Size\s+(\d+)/.exec(trailer)?.[1]);
    const root = Number(/\/Root\s+(\d+)\s+0\s+R/.exec(trailer)?.[1]);
    // PDF 1.3 (PDF/X) always has this table, in one section: a row per object, from object 0.
    const rows = table.split(/\r?\n/);
    const catalogAt = Number(rows[2 + root]?.slice(0, 10));
    if (rows[0] !== "xref" || rows[1] !== `0 ${count}` || !Number.isInteger(catalogAt)) {
      throw new Error(`${pdfPath} has no cross-reference table`);
    }
    const catalogEnd = (await read(catalogAt, Math.min(size, catalogAt + 65_536))).split("endobj")[0]!;
    const close = catalogEnd.lastIndexOf(">>");
    const catalog = `${catalogEnd.slice(0, close)}/Metadata ${count} 0 R\n${catalogEnd.slice(close)}endobj\n`;

    const xmp = packet(flavor);
    const metadata =
      `${count} 0 obj\n<</Type /Metadata /Subtype /XML /Length ${xmp.length}>>\nstream\n${xmp}\nendstream\nendobj\n`;
    const metadataAt = size + 1;
    const newCatalogAt = metadataAt + metadata.length;
    const row = (at: number) => `${String(at).padStart(10, "0")} 00000 n \n`;
    const update =
      `\n${metadata}${catalog}` +
      `xref\n${root} 1\n${row(newCatalogAt)}${count} 1\n${row(metadataAt)}` +
      `trailer\n${trailer.replace(/\/Size\s+\d+/, `/Size ${count + 1} /Prev ${xref}`)}\n` +
      `startxref\n${newCatalogAt + catalog.length}\n%%EOF\n`;
    await file.write(Buffer.from(update, "latin1"), 0, update.length, size);
  } finally {
    await file.close();
  }
}
