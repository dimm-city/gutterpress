/**
 * image-classes — the shared class table + token-preserving attrs editing.
 *
 * The drift gate at the bottom is the load-bearing test: the desktop's
 * option tables mirror core's GUTTERPRESS_CSS vocabulary, and this is the check
 * that keeps a class from existing in one place but not the other (the
 * pre-gp-* surface had the list hand-copied in four places).
 */
import { describe, expect, test } from "bun:test";

import {
  IMAGE_PIN_ALIGNMENT_OPTIONS,
  IMAGE_LAYER_OPTIONS,
  IMAGE_POSITION_OPTIONS,
  IMAGE_FLUSH_CLASS,
  IMAGE_SHAPE_CLASS,
  IMAGE_SIZE_OPTIONS,
  IMAGE_SPACING_OPTIONS,
  getPinAlignment,
  getLayerClass,
  getPositionClass,
  getSizeClass,
  getSpacingClass,
  getWidth,
  hasFlushClass,
  hasShapeClass,
  normalizeClassInput,
  serializeImageAttrs,
  setPinAlignment,
  setLayerClass,
  setPositionClass,
  setFlushClass,
  setShapeClass,
  setSizeClass,
  setSpacingClass,
  setWidth,
  tokenizeImageAttrs,
} from "../../src/lib/editor/image-classes";

describe("tokenizeImageAttrs / serializeImageAttrs", () => {
  test("empty and brace-only input → no tokens → empty suffix", () => {
    expect(tokenizeImageAttrs("")).toEqual([]);
    expect(tokenizeImageAttrs("{}")).toEqual([]);
    expect(serializeImageAttrs([])).toBe("");
  });

  test("splits classes, ids, and key=val, preserving order", () => {
    expect(tokenizeImageAttrs('{.gp-right .gp-size-30 #fig width="300px"}')).toEqual([
      ".gp-right",
      ".gp-size-30",
      "#fig",
      'width="300px"',
    ]);
  });

  test("a quoted value with spaces stays one token", () => {
    expect(tokenizeImageAttrs('{width="30 px" .center}')).toEqual(['width="30 px"', ".center"]);
  });

  test("round-trips unknown tokens byte-for-byte", () => {
    const raw = '{.gp-right .my-note #fig1 data-x="a b" .gp-size-30}';
    expect(serializeImageAttrs(tokenizeImageAttrs(raw))).toBe(raw);
  });

  test("flattens consecutive attribute groups before a facet edit", () => {
    const tokens = tokenizeImageAttrs("{.gp-right}{width=40% .custom}");
    expect(tokens).toEqual([".gp-right", "width=40%", ".custom"]);
    expect(serializeImageAttrs(setWidth(tokens, "55%"))).toBe(
      '{.gp-right width="55%" .custom}',
    );
  });
});

describe("facet getters", () => {
  test("getWidth reads quoted and bare values, empty when absent", () => {
    expect(getWidth(tokenizeImageAttrs('{width="300px"}'))).toBe("300px");
    expect(getWidth(tokenizeImageAttrs("{width=80%}"))).toBe("80%");
    expect(getWidth(tokenizeImageAttrs("{.gp-left}"))).toBe("");
  });

  test("getPositionClass returns the class AS WRITTEN — canonical or legacy alias", () => {
    expect(getPositionClass(tokenizeImageAttrs("{.gp-right}"))).toBe("gp-right");
    expect(getPositionClass(tokenizeImageAttrs("{.float-right}"))).toBe("float-right");
    expect(getPositionClass(tokenizeImageAttrs("{.gp-size-30}"))).toBeUndefined();
  });

  test("getSizeClass finds sizes and ignores positions", () => {
    expect(getSizeClass(tokenizeImageAttrs("{.gp-right .gp-size-30}"))).toBe("gp-size-30");
    expect(getSizeClass(tokenizeImageAttrs("{.gp-right}"))).toBeUndefined();
  });
});

describe("facet setters preserve everything else", () => {
  const raw = '{width="300px" .gp-right .gp-size-30 .my-note #fig1}';

  test("setWidth replaces in place, keeping token order", () => {
    const tokens = setWidth(tokenizeImageAttrs(raw), "50%");
    expect(serializeImageAttrs(tokens)).toBe('{width="50%" .gp-right .gp-size-30 .my-note #fig1}');
  });

  test("setWidth(null) removes only the width token", () => {
    const tokens = setWidth(tokenizeImageAttrs(raw), null);
    expect(serializeImageAttrs(tokens)).toBe("{.gp-right .gp-size-30 .my-note #fig1}");
  });

  test("setPositionClass rewrites a legacy alias in place when asked", () => {
    const tokens = setPositionClass(tokenizeImageAttrs("{.float-right .gp-size-30}"), "gp-left");
    expect(serializeImageAttrs(tokens)).toBe("{.gp-left .gp-size-30}");
  });

  test("setPositionClass appends when the facet is absent", () => {
    const tokens = setPositionClass(tokenizeImageAttrs("{.gp-size-30}"), "gp-center");
    expect(serializeImageAttrs(tokens)).toBe("{.gp-size-30 .gp-center}");
  });

  test("setSizeClass never touches position, custom classes, or ids", () => {
    const tokens = setSizeClass(tokenizeImageAttrs(raw), "gp-size-60");
    expect(serializeImageAttrs(tokens)).toBe('{width="300px" .gp-right .gp-size-60 .my-note #fig1}');
  });

  test("clearing the only facet of a single-token suffix yields no suffix", () => {
    expect(serializeImageAttrs(setPositionClass(tokenizeImageAttrs("{.gp-right}"), null))).toBe("");
  });
});

// A pinned position is COMPOSED (.gp-pin + up to two edge words), and
// .gp-left/.gp-right are dual-purpose — flow floats alone, pin edges under
// .gp-pin. Editing position as a single token corrupted pinned images:
// clearing {.gp-pin .gp-bottom .gp-right} dropped only .gp-pin and left
// .gp-right as a live right float instead of an inline image, and switching
// to another position left the edge words behind to fight it.
describe("pinned positions are edited as one composed set", () => {
  test("clearing a pinned position removes the pin AND its edge modifiers", () => {
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-bottom .gp-right}");
    expect(serializeImageAttrs(setPositionClass(tokens, null))).toBe("");
  });

  test("pin is recognized regardless of token order, and clearing still empties it", () => {
    const tokens = tokenizeImageAttrs("{.gp-right .gp-pin}");
    expect(getPositionClass(tokens)).toBe("gp-pin");
    expect(serializeImageAttrs(setPositionClass(tokens, null))).toBe("");
  });

  test("switching from pin to a flow position drops every edge word", () => {
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-top .gp-left}");
    expect(serializeImageAttrs(setPositionClass(tokens, "gp-center"))).toBe("{.gp-center}");
  });

  test("non-position tokens survive clearing a pinned position", () => {
    const tokens = tokenizeImageAttrs('{width="200px" .gp-pin .gp-bottom .gp-size-30 .my-note}');
    expect(serializeImageAttrs(setPositionClass(tokens, null))).toBe(
      '{width="200px" .gp-size-30 .my-note}',
    );
  });

  test("the new position takes the slot the old one occupied", () => {
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-bottom .gp-size-30}");
    expect(serializeImageAttrs(setPositionClass(tokens, "gp-right"))).toBe(
      "{.gp-right .gp-size-30}",
    );
  });

  test("re-selecting pin on an already-pinned image keeps its edge words", () => {
    // The context menu seeds its prompt with the current position, so
    // confirming "pin" unchanged must not silently reset the edges.
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-bottom .gp-right}");
    expect(serializeImageAttrs(setPositionClass(tokens, "gp-pin"))).toBe(
      "{.gp-pin .gp-bottom .gp-right}",
    );
  });

  test("switching a flow float to pin leaves a centered pin, edges untouched", () => {
    const tokens = tokenizeImageAttrs("{.gp-right .gp-size-30}");
    expect(serializeImageAttrs(setPositionClass(tokens, "gp-pin"))).toBe("{.gp-pin .gp-size-30}");
  });

  test("inert gp-top/gp-bottom on a NON-pinned image are left alone", () => {
    // They do nothing without .gp-pin; this module edits one facet rather
    // than tidying tokens the user did not ask about.
    const tokens = tokenizeImageAttrs("{.gp-top .gp-right .gp-size-30}");
    expect(serializeImageAttrs(setPositionClass(tokens, null))).toBe("{.gp-top .gp-size-30}");
  });
});

describe("pin alignment is an explicit composed choice", () => {
  test("reads and replaces both pin edge classes without touching other facets", () => {
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-top .gp-left .gp-size-30 .my-note}");
    expect(getPinAlignment(tokens)).toBe("top-left");
    expect(
      serializeImageAttrs(setPinAlignment(tokens, "bottom-right")),
    ).toBe("{.gp-pin .gp-bottom .gp-right .gp-size-30 .my-note}");
  });

  test("center removes edge modifiers but keeps the pin itself", () => {
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-bottom .gp-right}");
    expect(serializeImageAttrs(setPinAlignment(tokens, "center"))).toBe("{.gp-pin}");
  });

  test("the option table includes every supported edge combination", () => {
    expect(IMAGE_PIN_ALIGNMENT_OPTIONS.map((option) => option.value)).toEqual([
      "center",
      "top",
      "bottom",
      "left",
      "right",
      "top-left",
      "top-right",
      "bottom-left",
      "bottom-right",
    ]);
  });
});

describe("float and shape spacing facet", () => {
  test("reads, replaces, and clears only gp-tight/gp-loose", () => {
    const tokens = tokenizeImageAttrs("{.gp-right .gp-tight .gp-shape .custom}");
    expect(getSpacingClass(tokens)).toBe("gp-tight");
    const loose = setSpacingClass(tokens, "gp-loose");
    expect(serializeImageAttrs(loose)).toBe("{.gp-right .gp-loose .gp-shape .custom}");
    expect(serializeImageAttrs(setSpacingClass(loose, null))).toBe(
      "{.gp-right .gp-shape .custom}",
    );
  });
});

describe("depth layer facet", () => {
  test("lists, reads, replaces, and clears the complete core depth ladder", () => {
    expect(IMAGE_LAYER_OPTIONS.map((option) => option.class)).toEqual([
      "gp-behind", "gp-base", "gp-raised", "gp-front",
    ]);
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-raised .custom}");
    expect(getLayerClass(tokens)).toBe("gp-raised");
    const front = setLayerClass(tokens, "gp-front");
    expect(serializeImageAttrs(front)).toBe("{.gp-pin .gp-front .custom}");
    expect(serializeImageAttrs(setLayerClass(front, null))).toBe("{.gp-pin .custom}");
  });
});

describe("size facet", () => {
  test("runs 10% to 90% in 10% steps, smallest first, then the full width, the full height and both", () => {
    expect(IMAGE_SIZE_OPTIONS.map((o) => [o.class, o.label])).toEqual([
      ["gp-size-10", "10%"],
      ["gp-size-20", "20%"],
      ["gp-size-30", "30%"],
      ["gp-size-40", "40%"],
      ["gp-size-50", "50%"],
      ["gp-size-60", "60%"],
      ["gp-size-70", "70%"],
      ["gp-size-80", "80%"],
      ["gp-size-90", "90%"],
      ["gp-full-width", "Full width"],
      ["gp-full-height", "Full height"],
      ["gp-full", "Full width and height (cropped to fill)"],
    ]);
    expect(normalizeClassInput(IMAGE_SIZE_OPTIONS, "full-width")).toBe("gp-full-width");
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "full")).toBeUndefined();
    // A full size is a size, so it combines with a pin (a position).
    expect(serializeImageAttrs(setSizeClass(tokenizeImageAttrs("{.gp-pin .gp-bottom}"), "gp-full-width"))).toBe("{.gp-pin .gp-bottom .gp-full-width}");
    expect(normalizeClassInput(IMAGE_SIZE_OPTIONS, "30")).toBe("gp-size-30");
    expect(normalizeClassInput(IMAGE_SIZE_OPTIONS, ".gp-size-90")).toBe("gp-size-90");
    expect(serializeImageAttrs(setSizeClass(tokenizeImageAttrs("{.gp-pin .gp-size-60}"), "gp-size-90"))).toBe("{.gp-pin .gp-size-90}");
  });

  test("the named sizes are gone: nothing reads them as a size, so none is rewritten or carried along", () => {
    for (const named of ["gp-small", "gp-medium", "gp-large", "gp-xl", "gp-xxl"]) {
      expect(getSizeClass(tokenizeImageAttrs(`{.${named}}`))).toBeUndefined();
      expect(normalizeClassInput(IMAGE_SIZE_OPTIONS, named)).toBeUndefined();
    }
  });
});

describe("normalizeClassInput", () => {
  test("accepts short names, canonical classes, and legacy aliases", () => {
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "right")).toBe("gp-right");
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "gp-right")).toBe("gp-right");
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "float-right")).toBe("gp-right");
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, ".Center ")).toBe("gp-center");
    expect(normalizeClassInput(IMAGE_SIZE_OPTIONS, "50")).toBe("gp-size-50");
  });

  test("rejects unknown input rather than guessing", () => {
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "sideways")).toBeUndefined();
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "")).toBeUndefined();
    // The old prompt suggested "left" but wrote a nonexistent {.left} — the
    // short name must now resolve to the real class instead.
    expect(normalizeClassInput(IMAGE_POSITION_OPTIONS, "left")).toBe("gp-left");
  });
});

// `.gp-flush` is the escape hatch that runs a pinned image to the paper's
// edge instead of the printer's art-safe line (core zeroes the pin box's
// insets). It is a boolean facet rather than part of the alignment token set
// because it is orthogonal to WHICH edge — and it has to be an image class at
// all because this dialog can set image classes and nothing else.
describe("flush facet (boolean)", () => {
  test("toggles .gp-flush on and off without touching anything else", () => {
    const tokens = tokenizeImageAttrs("{.gp-pin .gp-bottom .my-note}");
    const on = setFlushClass(tokens, true);
    expect(serializeImageAttrs(on)).toBe("{.gp-pin .gp-bottom .my-note .gp-flush}");
    expect(hasFlushClass(on)).toBe(true);
    const off = setFlushClass(on, false);
    expect(serializeImageAttrs(off)).toBe("{.gp-pin .gp-bottom .my-note}");
    expect(hasFlushClass(off)).toBe(false);
  });

  test("the class name matches the core vocabulary the CSS keys off", () => {
    expect(IMAGE_FLUSH_CLASS).toBe("gp-flush");
  });

  test("survives an alignment change — the two facets are independent", () => {
    let tokens = tokenizeImageAttrs("{.gp-pin .gp-bottom .gp-flush}");
    tokens = setPinAlignment(tokens, "top-right");
    expect(hasFlushClass(tokens)).toBe(true);
    expect(serializeImageAttrs(tokens)).toBe("{.gp-pin .gp-top .gp-right .gp-flush}");
  });

  test("clearing the pin leaves no orphan flush behaviour to explain", () => {
    // Position and flush are separate facets, so clearing the position keeps
    // the class in the source — inert, because core's selectors all require
    // `.gp-pin` alongside it. This is the same shape `.gp-top` already has.
    const tokens = setPositionClass(tokenizeImageAttrs("{.gp-pin .gp-bottom .gp-flush}"), null);
    expect(hasFlushClass(tokens)).toBe(true);
    expect(serializeImageAttrs(tokens)).toBe("{.gp-flush}");
  });
});

describe("shape facet (boolean)", () => {
  test("toggles .gp-shape on and off without touching anything else", () => {
    const tokens = tokenizeImageAttrs("{.gp-right .my-note}");
    const on = setShapeClass(tokens, true);
    expect(serializeImageAttrs(on)).toBe("{.gp-right .my-note .gp-shape}");
    expect(hasShapeClass(on)).toBe(true);
    const off = setShapeClass(on, false);
    expect(serializeImageAttrs(off)).toBe("{.gp-right .my-note}");
    expect(hasShapeClass(off)).toBe(false);
  });

  test("setting an already-set state is a no-op in content terms", () => {
    const tokens = tokenizeImageAttrs("{.gp-shape}");
    expect(serializeImageAttrs(setShapeClass(tokens, true))).toBe("{.gp-shape}");
  });
});

describe("drift gate against core GUTTERPRESS_CSS", () => {
  // The core Gutterpress CSS module is deliberately self-contained ESM,
  // so the sibling-package source import works under bun test without
  // building the lib. If this import ever breaks, fall back to reading the
  // file as text and scanning for the selectors.
  test("every canonical class the desktop offers exists as a GUTTERPRESS_CSS selector", async () => {
    const { GUTTERPRESS_CSS } = await import("../../../cli/src/lib/markdown/gutterpress-css.ts");
    const canonical = [
      ...IMAGE_POSITION_OPTIONS.map((o) => o.class),
      ...IMAGE_SIZE_OPTIONS.map((o) => o.class),
      ...IMAGE_SPACING_OPTIONS.map((o) => o.class),
      ...IMAGE_LAYER_OPTIONS.map((o) => o.class),
      ...IMAGE_PIN_ALIGNMENT_OPTIONS.flatMap((o) => o.classes),
      IMAGE_SHAPE_CLASS,
    ];
    expect(canonical.length).toBeGreaterThan(0);
    for (const cls of canonical) {
      expect(GUTTERPRESS_CSS).toContain(`.${cls}`);
    }
  });

  test("no legacy alias exists as a GUTTERPRESS_CSS selector — removal must stick", async () => {
    // Aliases are a desktop-side READ convenience for migrating old books;
    // if one reappears in core CSS the vocabulary is duplicated again.
    const { GUTTERPRESS_CSS } = await import("../../../cli/src/lib/markdown/gutterpress-css.ts");
    const aliases = [...IMAGE_POSITION_OPTIONS, ...IMAGE_SIZE_OPTIONS].flatMap(
      (o) => o.aliases ?? [],
    );
    expect(aliases.length).toBeGreaterThan(0);
    for (const alias of aliases) {
      expect(GUTTERPRESS_CSS).not.toContain(`.${alias} `);
      expect(GUTTERPRESS_CSS).not.toContain(`.${alias},`);
    }
  });
});
