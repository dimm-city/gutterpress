import { outputConditionFor } from "../../lib/icc-profile";

type PdfxFlavor = "x1a" | "x3";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRef(value: unknown): value is string {
  return typeof value === "string" && /^\d+\s+\d+\s+R$/.test(value);
}

function getObjectsRoot(doc: unknown): JsonObject | null {
  if (!isObject(doc)) return null;
  const objects = doc.objects;
  return isObject(objects) ? objects : null;
}

function resolveRef(objects: JsonObject, ref: unknown): JsonObject | null {
  if (!isRef(ref)) return null;
  const resolved = objects[ref];
  return isObject(resolved) ? resolved : null;
}

function resolveDict(objects: JsonObject, value: unknown): JsonObject | null {
  if (isObject(value)) return value;
  return resolveRef(objects, value);
}

function getCatalog(objects: JsonObject): JsonObject | null {
  const trailer = objects.trailer;
  if (!isObject(trailer)) return null;
  return resolveRef(objects, trailer["/Root"]);
}

function getInfoDict(objects: JsonObject): JsonObject | null {
  const trailer = objects.trailer;
  if (!isObject(trailer)) return null;
  return resolveRef(objects, trailer["/Info"]);
}

export function parseQpdfObjectsJson(stdout: string): JsonObject | null {
  try {
    return getObjectsRoot(JSON.parse(stdout));
  } catch {
    return null;
  }
}

/**
 * The OutputIntent's structural problems, among them a missing
 * `/OutputConditionIdentifier`, which PDF/X requires. With
 * `profileDescription` (the embedded `/DestOutputProfile`'s ICC description,
 * which qpdf's object JSON does not carry), also whether the identifier names
 * that profile's printing condition. Only a profile Gutterpress knows the
 * registry name of can be judged that way; another profile's identifier is
 * left alone.
 */
export function getPdfxOutputIntentIssues(
  objects: JsonObject,
  profileDescription?: string
): string[] {
  const issues: string[] = [];
  const catalog = getCatalog(objects);

  if (!catalog) {
    issues.push("Unable to resolve Catalog object from trailer /Root.");
    return issues;
  }

  const outputIntents = catalog["/OutputIntents"];
  if (!Array.isArray(outputIntents) || outputIntents.length === 0) {
    issues.push("Catalog is missing a non-empty /OutputIntents array.");
    return issues;
  }

  const intentDict = outputIntents
    .map((intent) => resolveDict(objects, intent))
    .find((intent): intent is JsonObject => Boolean(intent));

  if (!intentDict) {
    issues.push("Catalog /OutputIntents entries do not resolve to dictionaries.");
    return issues;
  }

  if (intentDict["/Type"] !== "/OutputIntent") {
    issues.push("OutputIntent dictionary must include /Type /OutputIntent.");
  }

  if (intentDict["/S"] !== "/GTS_PDFX") {
    issues.push("OutputIntent dictionary must include /S /GTS_PDFX.");
  }

  const destOutputProfile = intentDict["/DestOutputProfile"];
  if (!isRef(destOutputProfile)) {
    issues.push("/DestOutputProfile must be an indirect object reference.");
  } else if (!resolveRef(objects, destOutputProfile)) {
    issues.push("/DestOutputProfile reference does not resolve to an object.");
  }

  const identifier = intentDict["/OutputConditionIdentifier"];
  const expected = profileDescription ? outputConditionFor(profileDescription) : undefined;
  if (typeof identifier !== "string" || identifier.length === 0) {
    issues.push("OutputIntent dictionary must include a string /OutputConditionIdentifier.");
  } else if (expected?.registered && identifier !== expected.identifier) {
    issues.push(
      `/OutputConditionIdentifier (${identifier}) does not name the embedded profile's printing condition (${expected.identifier}).`
    );
  }

  return issues;
}

const X1A_VERSIONS = ["PDF/X-1:2001", "PDF/X-1a:2001"];
const X3_VERSION = "PDF/X-3:2002";

/**
 * The file is judged by the PDF/X version it declares, as long as that is one
 * of the two DriveThru accepts ("PDF/X-1a:2001 or PDF/X-3:2002"), not by the
 * book's `pdfx.flavor`: a file another tool exported as X-3 is fine (#566).
 * The accepted versions are matched exactly: a PDF/X-1a:2001 file declares
 * `/GTS_PDFXVersion (PDF/X-1:2001)` (some tools write `PDF/X-1a:2001`) and
 * puts the "a" in `/GTS_PDFXConformance`, which is then required; an X-3 file
 * declares `PDF/X-3:2002`. Other versions, the 2003 revisions included, are
 * reported. A file that declares no version is judged by the book's `flavor`.
 */
export function getPdfxMetadataIssues(
  objects: JsonObject,
  flavor: PdfxFlavor
): string[] {
  const issues: string[] = [];
  const info = getInfoDict(objects);

  if (!info) {
    issues.push("Trailer /Info dictionary is missing; PDF/X DOCINFO markers unavailable.");
    return issues;
  }

  const version = info["/GTS_PDFXVersion"];
  if (typeof version !== "string" || version.length === 0) {
    issues.push("DOCINFO is missing /GTS_PDFXVersion.");
  } else if (!X1A_VERSIONS.includes(version) && version !== X3_VERSION) {
    issues.push(
      `DOCINFO /GTS_PDFXVersion (${version}) is not PDF/X-1a:2001 or PDF/X-3:2002.`
    );
  }

  const isX1a =
    typeof version === "string" && version.length > 0
      ? X1A_VERSIONS.includes(version)
      : flavor === "x1a";
  if (isX1a) {
    const conformance = info["/GTS_PDFXConformance"];
    if (typeof conformance !== "string" || conformance.length === 0) {
      issues.push("DOCINFO is missing /GTS_PDFXConformance for PDF/X-1a.");
    } else if (!conformance.includes("PDF/X-1a")) {
      issues.push(
        `DOCINFO /GTS_PDFXConformance (${conformance}) does not match PDF/X-1a.`
      );
    }
  }

  const trapped = info["/Trapped"];
  if (trapped !== "/True" && trapped !== "/False" && trapped !== "/Unknown") {
    issues.push("DOCINFO is missing /Trapped (required for PDF/X conformance).");
  }

  return issues;
}
