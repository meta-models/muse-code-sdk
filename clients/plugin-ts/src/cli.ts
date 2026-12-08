#!/usr/bin/env node
// The command `muse-code-plugin`, which `npx -p @muse-code/sdk muse-code-plugin build [dir]` runs: build.ts holds it.

import { cli } from "./build.ts";

process.exitCode = await cli(process.argv.slice(2));
