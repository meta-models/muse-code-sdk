#!/usr/bin/env bash
# MSP TypeScript typecheck.
#
# Proves the MSP declarations in the schema directory the caller supplies
# in TBH_MSP_SCHEMA_DIR compile under `tsc --strict --noEmit` with no hand
# edits. There is no default: a caller that builds the protocol exports
# its own bundle first (`msp-export --out <dir>`) and names that render,
# because a committed copy can fall behind the wire types until someone
# regenerates it. A tree that ships no exporter names its own `schema/msp`
# explicitly instead.
#
# This runs in the non-required, path-filtered SDK TypeScript lane — NOT in a
# required run: no required job ships a TypeScript compiler, and the Rust
# build never invokes `tsc`. It is also runnable locally anywhere Node/npm
# are installed.
#
# Supply-chain rule: NEVER bare `npx tsc` — that resolves to
# the unrelated, deprecated npm package literally named `tsc`, not Microsoft's
# `typescript`. The compiler here is the `typescript` package pinned to an
# exact version, and the resolved version is asserted before it is trusted.
#
# Exit: 0 clean / 1 the declarations fail to typecheck / 2 fail-closed
# (no supplied directory, missing file, no npx, or the pinned compiler
# cannot be resolved or reports the wrong version — a typecheck that
# silently no-ops is a green light that checked nothing).
set -uo pipefail

# The single source of the pin. Bump deliberately; CI and local runs share it.
TYPESCRIPT_VERSION="7.0.2"

if [ -z "${TBH_MSP_SCHEMA_DIR:-}" ]; then
  echo "FAIL: TBH_MSP_SCHEMA_DIR has no schema directory; run msp-export --out <dir> and name that dir, or name schema/msp explicitly where no exporter ships."
  exit 2
fi
# A relative directory names what the caller meant, so it resolves against
# the caller's directory rather than this script's tree.
case "$TBH_MSP_SCHEMA_DIR" in
  /*) SCHEMA_DIR="$TBH_MSP_SCHEMA_DIR" ;;
  *) SCHEMA_DIR="$PWD/$TBH_MSP_SCHEMA_DIR" ;;
esac
if [ ! -d "$SCHEMA_DIR" ]; then
  echo "FAIL: TBH_MSP_SCHEMA_DIR=$SCHEMA_DIR is not a directory holding msp.d.ts; produce it with msp-export --out $SCHEMA_DIR."
  exit 2
fi

# The stable declarations are always required. The experimental twin is
# required where its bundle ships, which its manifest marks: an export
# carries both, while the published SDK mirror carries the experimental
# schema document alone, and this script must keep working there.
FILES=("$SCHEMA_DIR/msp.d.ts")
if [ -f "$SCHEMA_DIR/experimental/manifest.json" ]; then
  FILES+=("$SCHEMA_DIR/experimental/msp.d.ts")
fi

for file in "${FILES[@]}"; do
  if [ ! -f "$file" ]; then
    echo "FAIL: $file is missing from TBH_MSP_SCHEMA_DIR — nothing to typecheck, failing closed. Produce the directory with msp-export --out $SCHEMA_DIR."
    exit 2
  fi
done

if ! command -v npx >/dev/null 2>&1; then
  echo "FAIL: npx not found — cannot run the pinned TypeScript compiler, failing closed."
  echo "Install Node.js (any recent version; CI uses Node 22) and re-run."
  exit 2
fi

# Resolve the pinned compiler and prove it is the version we asked for before
# trusting anything it says about the declarations.
reported="$(npx --yes --package "typescript@${TYPESCRIPT_VERSION}" tsc --version 2>&1)"
if [ "$?" -ne 0 ] || [ "$reported" != "Version ${TYPESCRIPT_VERSION}" ]; then
  echo "FAIL: could not resolve typescript@${TYPESCRIPT_VERSION} (got: ${reported}) — failing closed."
  exit 2
fi

# Typecheck each surface separately so a failure names the file it came from.
for file in "${FILES[@]}"; do
  if output="$(npx --yes --package "typescript@${TYPESCRIPT_VERSION}" tsc --strict --noEmit "$file" 2>&1)"; then
    echo "OK: ${file} typechecks under tsc ${TYPESCRIPT_VERSION} --strict --noEmit."
  else
    echo "FAIL: ${file} does not typecheck under tsc ${TYPESCRIPT_VERSION} --strict --noEmit:"
    echo "$output"
    echo "The file is generated — fix the renderer and regenerate;"
    echo "never hand-edit the declarations."
    exit 1
  fi
done
exit 0
