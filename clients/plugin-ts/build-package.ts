#!/usr/bin/env node
// Builds this package into dist/: its JavaScript, with no comment, and its declarations, with their doc comments, which
// editors show. Node strips no types under node_modules, so an installed copy needs the JavaScript. The compiler keeps a
// declaration's relative imports of `.ts` files as the source names them, so the build points them at the `.js` files,
// as every TypeScript setup reads them.
//
//   node build-package.ts    (npm run build)

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A relative import of a `.ts` file in a declaration: `from "./index.ts"`, `import("./index.ts")`. */
const TS_IMPORT = /((?:\bfrom\s+|\bimport\s*\(\s*)["']\.{1,2}\/[^"']+)\.ts(["'])/g;

/**
 * Compiles the package whose sources and `tsconfig.dist.json` are in `dir` into `out`, with the TypeScript compiler
 * that `dir` finds, and returns the files of `out`. It throws the compiler's output when the sources don't compile.
 */
export function buildPackage(dir: string, out: string): string[] {
  const tsc = path.join(path.dirname(createRequire(path.join(dir, "package.json")).resolve("typescript/package.json")), "bin", "tsc");
  fs.rmSync(out, { recursive: true, force: true });
  try {
    // Two passes: everything without comments, then the declarations again, with them. A pass that hangs stops at the
    // time limit, so the build fails with an error and doesn't wait without end.
    for (const pass of [["--removeComments"], ["--emitDeclarationOnly"]]) execFileSync(process.execPath, [tsc, "-p", path.join(dir, "tsconfig.dist.json"), "--outDir", out, ...pass], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
  } catch (error) {
    // execFileSync's error carries the compiler's output; anything else thrown carries none.
    const output = (key: "stdout" | "stderr") => (error instanceof Error && key in error ? String(Reflect.get(error, key) ?? "") : "");
    throw new Error(`tsc couldn't compile the package:\n${output("stdout")}${output("stderr")}`, { cause: error });
  }
  const files = fs.readdirSync(out).sort();
  for (const file of files.filter((f) => f.endsWith(".d.ts"))) {
    const text = fs.readFileSync(path.join(out, file), "utf8");
    fs.writeFileSync(path.join(out, file), text.replace(TS_IMPORT, "$1.js$2"));
  }
  return files;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  for (const file of buildPackage(dir, path.join(dir, "dist"))) console.log(`dist/${file}`);
}
