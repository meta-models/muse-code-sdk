#!/usr/bin/env node
/**
 * Build the plugin part of the tarball: `dist/plugin`.
 *
 * The plugin tools ship inside `@muse-code/sdk`: the subpaths
 * `./plugin`, `./plugin/stdio` and `./plugin/tree`, and the command
 * `muse-code-plugin`. Their source is `clients/plugin-ts/src`, which has its
 * own compiler settings and its own tests. This step runs on `prepack`, after
 * `tsc --build`, and compiles that source into `dist/plugin` with the build
 * function of that folder. It writes build output only.
 *
 * The build function is a TypeScript file, so this step needs a Node that
 * runs TypeScript files as they are (Node 22.18 or later). The installed
 * package does not: `dist/plugin` holds JavaScript and declarations.
 */

import { chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const pluginSource = join(packageDir, "..", "plugin-ts");
const out = join(packageDir, "dist", "plugin");

const { buildPackage } = await import(join(pluginSource, "build-package.ts"));
const files = buildPackage(pluginSource, out);
// npm sets the mode of a `bin` file at install. A run from a checkout has no
// install, so the build sets it too.
chmodSync(join(out, "cli.js"), 0o755);
for (const file of files) console.log(`dist/plugin/${file}`);
