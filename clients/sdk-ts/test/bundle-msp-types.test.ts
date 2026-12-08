/**
 * `scripts/bundle-msp-types.mjs` replaces files, it never rewrites one in
 * place (#126253).
 *
 * The suite packs the real package while other `node --test` children read
 * the emitted declarations out of the same `dist/`. A write in place empties
 * the file before it fills it, so a reader in that gap gets a file with no
 * text. A replacement by rename has no such gap: a reader gets the whole old
 * file or the whole new one.
 *
 * The tests hold a file open across the step. An open file follows its
 * content, not its name, so it tells the two apart with no race and no clock:
 * after a rename it still reads the old text, after a write in place it reads
 * the new one.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  closeSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const realScript = join(packageDir, "scripts", "bundle-msp-types.mjs");

/** Failure-only cap for the child join: it fires only if the script wedges. */
const CHILD_CAP_MS = 180000;

const fixtureDirs: string[] = [];
after(() => {
  for (const dir of fixtureDirs) rmSync(dir, { recursive: true, force: true });
});

interface Fixture {
  script: string;
  generated: string;
  dist: string;
  distSrc: string;
}

/**
 * A workspace of its own with the layout the script reads: the generated
 * declarations two folders above the package, and a build output with two
 * declarations that name the MSP package as a module.
 */
function fixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), "sdk-bundle-msp-"));
  fixtureDirs.push(root);
  const pkg = join(root, "clients", "sdk-ts");
  const script = join(pkg, "scripts", "bundle-msp-types.mjs");
  const generated = join(root, "schema", "msp", "msp.d.ts");
  const dist = join(pkg, "dist");
  const distSrc = join(dist, "src");
  mkdirSync(dirname(script), { recursive: true });
  mkdirSync(dirname(generated), { recursive: true });
  mkdirSync(join(distSrc, "facade"), { recursive: true });
  cpSync(realScript, script);
  writeFileSync(generated, "export interface Wire { first: true }\n");
  writeFileSync(join(distSrc, "index.d.ts"), 'export type { Wire } from "@muse-code/msp";\n');
  writeFileSync(
    join(distSrc, "facade", "client.d.ts"),
    'import type { Wire } from "@muse-code/msp";\nexport declare function wire(): Wire;\n',
  );
  return { script, generated, dist, distSrc };
}

function bundle(fx: Fixture): void {
  // A healthy run ends far sooner; without the cap, a wedged script hangs the suite.
  execFileSync(process.execPath, [fx.script], {
    stdio: ["ignore", "pipe", "pipe"],
    timeout: CHILD_CAP_MS,
    killSignal: "SIGKILL",
  });
}

/** The text of a file that was opened before `step` ran, read after it. */
function readThroughOpenFile(path: string, step: () => void): string {
  const handle = openSync(path, "r");
  try {
    step();
    return readFileSync(handle, "utf8");
  } finally {
    closeSync(handle);
  }
}

test("a reader that opened a declaration before the pack step still reads the whole file (#126253)", () => {
  const fx = fixture();
  const declaration = join(fx.distSrc, "facade", "client.d.ts");
  const before = readFileSync(declaration, "utf8");

  const seen = readThroughOpenFile(declaration, () => bundle(fx));

  assert.match(
    readFileSync(declaration, "utf8"),
    /from "\.\.\/msp\.js"/,
    "the step must repoint the declaration, or this test reads a file that nothing replaced",
  );
  assert.equal(
    seen,
    before,
    "the step changed the declaration under an open reader: it must replace the file, not write into it",
  );
});

test("a reader that opened the bundled declarations before a second pack step still reads the whole file (#126253)", () => {
  const fx = fixture();
  const bundled = join(fx.distSrc, "msp.d.ts");
  bundle(fx);
  const before = readFileSync(bundled, "utf8");
  writeFileSync(fx.generated, "export interface Wire { second: true }\n");

  const seen = readThroughOpenFile(bundled, () => bundle(fx));

  assert.match(
    readFileSync(bundled, "utf8"),
    /second: true/,
    "the second step must bundle the new declarations, or this test reads a file that nothing replaced",
  );
  assert.equal(
    seen,
    before,
    "the step changed the bundled declarations under an open reader: it must replace the file, not write into it",
  );
});

test("the pack step leaves only the build output behind (#126253)", () => {
  const fx = fixture();

  bundle(fx);

  assert.deepEqual(readdirSync(fx.dist), ["src"], "the step must remove its scratch folder");
  assert.deepEqual(
    readdirSync(fx.distSrc, { recursive: true }).map(String).sort(),
    ["facade", join("facade", "client.d.ts"), "index.d.ts", "msp.d.ts"],
    "dist/src must hold the declarations and the bundled copy, and no scratch file",
  );
});
