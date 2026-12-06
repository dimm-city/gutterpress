import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerHostServices } from "../../electron/server-bridge/host-services";
import { setLibForTests, type LibModule } from "../../src/routes/api/_lib/route";
import { makeHostServices } from "../support/host-services-fake";
import { POST } from "../../src/routes/api/lint/project/+server";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "gp-lint-route-"));
  registerHostServices(
    makeHostServices({ fsGuard: { projectRoots: () => [dir], readOnlyRoots: () => [] as string[] } }),
  );
});
afterEach(async () => {
  setLibForTests(null);
  await rm(dir, { recursive: true, force: true });
});

const call = () =>
  POST({ request: new Request("http://local.test/api/lint/project", { method: "POST", body: JSON.stringify({ projectDir: dir }) }) } as Parameters<typeof POST>[0]);

class FakeBuildError extends Error {}

test("live Problems includes source and target-specific image warnings without a PDF build", async () => {
  await writeFile(path.join(dir, "manifest.yaml"), "title: Problems regression\npreset: dtrpg\npublish:\n  drivethrurpg-print:\n");
  await writeFile(path.join(dir, "01.md"), "# Book\n\n![Large art](large.png)\n\n![Missing art](missing.png)\n");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  await writeFile(path.join(dir, "large.png"), Buffer.concat([png, Buffer.alloc(11_000_000)]));
  const lib = await import("gutterpress");
  setLibForTests(lib);

  const res = await call();
  expect(res.status).toBe(200);
  const entries = await res.json();
  expect(entries).toContainEqual(expect.objectContaining({ source: "source.links.local-refs", file: "01.md" }));
  expect(entries).toContainEqual(expect.objectContaining({
    source: "asset.image.file-size",
    file: "large.png",
    filePath: path.join(dir, "large.png"),
    severity: "warning",
    message: expect.stringMatching(/^\[drivethrurpg-print\] Image file too large:/),
  }));
  expect(entries.some((p: { source: string }) => p.source.startsWith("pdf."))).toBe(false);
});

test("a check run that cannot download a pinned extension reports why as a problem, not as a failed check", async () => {
  const message = "Could not download gp-x@1.0.0 (pinned in manifest.yaml): ECONNREFUSED. Check your internet connection and try again.";
  setLibForTests({
    BuildError: FakeBuildError,
    executeValidation: async () => {
      throw new FakeBuildError(message);
    },
  } as unknown as Partial<LibModule>);

  const res = await call();

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual([{ severity: "error", message, source: "extensions.restore" }]);
});

test("any other failure stays a failure", async () => {
  setLibForTests({
    BuildError: FakeBuildError,
    executeValidation: async () => {
      throw new Error("boom");
    },
  } as unknown as Partial<LibModule>);

  await expect(call()).rejects.toMatchObject({ status: 500 });
});
