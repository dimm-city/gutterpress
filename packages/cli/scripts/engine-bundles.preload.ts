// Test preload (bunfig.toml): bring the generated engine bundles up to date
// before any test loads them. A no-op when they are newer than every engine
// source.
import { buildEngineBundles } from "./build-engine-bundles.mjs";

await buildEngineBundles();
