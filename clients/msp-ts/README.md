# `@muse-code/msp`

Generated MSP wire types. Protocol types are never hand-written: a type
the generated layer lacks is a gap in the published schema, not a local
interface.

The package is one declaration file that re-exports
`schema/msp/msp.d.ts` **in place**. That artifact is rendered from the
protocol schema model; a required reproduction test pins the CLI export to
the build-time embed. The committed file can fall behind the embed until it
is regenerated, so to check a host against these types, compare the schema
fingerprint the SDK expects with the host's `schema.fingerprint` from
`initialize`. Consuming it directly needs no Rust toolchain.

Besides one type per schema definition, it carries three method → type
maps, keyed by wire method: `MspMethodMap` (`{ params, result }` per client
method), `MspNotificationMap` (`params` per notification) and
`MspServerRequestMap` (`{ params, result }` per server-initiated request).
`@muse-code/sdk` types its `request`, `command` and notification listeners
from them.

Nothing is copied into this directory. A second copy of the declarations
would fork from the generator-owned original — the failure mode the
fingerprint pin (`@muse-code/sdk`'s `EXPECTED_SCHEMA_FINGERPRINT`) exists
to catch.

## The loop

From a `muse-code-sdk` checkout:

```sh
npm ci          # installs the pinned workspace devDependencies from the lockfile
npm run check   # tsc --strict over this workspace's packages, this one's unknown-value types included
```

The SDK continuous-integration job runs exactly these commands.

## Unknown values

A newer host may send item kinds, statuses and other values that didn't
exist when these types were made, and the open types accept them: an unknown item still
carries its kind, status and `fallbackText`, which is what a client renders
generically. `test/unknown-values.types.ts` assigns five of those open types — the
item kind and status, the turn terminal, the error kind, and the session
status — along with the string fields beside them, so this package's check
fails if the committed declarations close any of the five. It doesn't sample
the rest, because the renderer's own tests already hold every open type in
the embed to the same arm.

Two things stay closed here, and both belong to the consumer.
`MspNotification` lists the known notification names, so it isn't the type
of an incoming wire method; read that as a string and ignore names you
don't know. The interfaces likewise name known fields only, so they aren't
a validator for wire JSON and shouldn't be used to reject a frame that
carries something extra.

## Coverage today

The committed declarations render the **envelope plane** — handshake
(`initialize`/`initialized`), the four frame shapes, `RequestId`,
`SchemaInfo`, the error taxonomy — AND the **session-view plane**
(`Item`, the `item/*` and `turn/*` notification params, session-state
params). `turn/unqueued` and `view/gap` are enrolled too; the ack and
snapshot shapes follow as they land. `@muse-code/sdk` binds to each as it
lands.

## Nothing is published

This package is not published during 0.x. `private: true` is the
enforcement. Only `@muse-code/sdk` may publish at 0.x: this package is
types-only and re-exports a declaration file from outside its own root, so
publishing it would ship a dangling type reference. The SDK tarball
carries the declarations it needs instead.
