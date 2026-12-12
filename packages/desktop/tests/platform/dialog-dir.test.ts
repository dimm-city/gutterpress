import { describe, expect, test } from "bun:test";
import { createDialogDir } from "../../electron/dialog-dir";

describe("file dialogs open where the last one was used (Electron 43 defaults to Downloads)", () => {
  test("before anything is picked, the options are left as they are", () => {
    const dir = createDialogDir();
    expect(dir.start({ title: "Add images" })).toEqual({ title: "Add images" });
    expect(dir.start({ defaultPath: "book.pdf" })).toEqual({ defaultPath: "book.pdf" });
  });

  test("the next dialog opens in the folder of the last thing picked", () => {
    const dir = createDialogDir();
    dir.remember("/books/field-guide/images/frog.png");
    expect(dir.start({ title: "Insert image" })).toEqual({ title: "Insert image", defaultPath: "/books/field-guide/images" });
  });

  test("a folder pick opens the next dialog beside it", () => {
    const dir = createDialogDir();
    dir.remember("/books/field-guide");
    expect(dir.start({}).defaultPath).toBe("/books");
  });

  test("a bare file name is offered in that folder; a full path is kept", () => {
    const dir = createDialogDir();
    dir.remember("/out/old.pdf");
    expect(dir.start({ defaultPath: "book.pdf" }).defaultPath).toBe("/out/book.pdf");
    expect(dir.start({ defaultPath: "/elsewhere/book.pdf" }).defaultPath).toBe("/elsewhere/book.pdf");
  });

  test("a cancelled dialog (nothing picked) changes nothing", () => {
    const dir = createDialogDir();
    dir.remember("/a/b.md");
    dir.remember(undefined);
    expect(dir.start({}).defaultPath).toBe("/a");
  });
});
