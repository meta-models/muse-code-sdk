"""Run the journey and print the segment report.

    python -m quickstart_journey --bin <path-to-release-built-muse>
    python -m quickstart_journey --bin <...> --no-provider
    python -m quickstart_journey --bin <...> --sync

The default is the provider-configured (acceptance) mode: the harness starts
a loopback fake first-party endpoint and points the host's HOME at it, so
every one of the twelve segments runs for real. Nothing leaves ``127.0.0.1``
and no API key is used.

``--no-provider`` selects the credential-free degradation path: no provider
is configured, so the host cannot run a model and the model-dependent
segments fail for real. That run is useful for isolating the segments that
need no model; it is NOT the acceptance artifact.

``--sync`` runs the sync rewrite: the same twelve steps on the sync
wrapper (``SyncMuseClient``), blocking verbs end to end.

Exit 0 means every required segment passed and every expect-block is still
accurate. Exit 1 means a required segment failed, or a blocked segment
started passing and now needs promoting.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys

from .journey import (
    JourneyOptions,
    run_configured_journey,
    run_configured_sync_journey,
    run_journey,
)
from .segments import format_report


def main(argv: list[str]) -> int:
    """The CLI: parse, run the selected mode, print the report."""
    parser = argparse.ArgumentParser(
        prog="python -m quickstart_journey",
        description="Run the Python quickstart journey against a muse host.",
    )
    parser.add_argument(
        "--bin",
        help="path to a muse binary (or set MUSE_BIN to an installed one, "
        "or to a release build of the host)",
    )
    # The sync rerun only exists in the provider-configured mode, so the
    # two flags can't combine. Refusing the pair (and any flag this program
    # doesn't know) matters here: silently running the other mode would
    # hand the reader a green report for a run they didn't ask for.
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--no-provider",
        action="store_true",
        help="run the credential-free degradation path instead",
    )
    mode.add_argument(
        "--sync",
        action="store_true",
        help="run the same steps on the blocking SyncMuseClient wrapper",
    )
    args = parser.parse_args(argv)
    muse_bin = args.bin or os.environ.get("MUSE_BIN") or ""
    if not muse_bin:
        parser.error("--bin is required unless MUSE_BIN is set")

    if args.sync:
        sync_result = run_configured_sync_journey(muse_bin)
        sys.stdout.write(format_report(sync_result.report) + "\n")
        sys.stdout.write(
            f"\nmode=sync-wrapper provider-configured "
            f"baseUrl={sync_result.base_url} "
            f"catalogGets={sync_result.catalog_gets} "
            f"scriptedToolCalls={sync_result.scripted_tool_calls}\n"
        )
        return 0 if sync_result.report.ok else 1

    if args.no_provider:
        report = asyncio.run(run_journey(JourneyOptions(muse_bin=muse_bin)))
        sys.stdout.write(format_report(report) + "\n")
        sys.stdout.write(
            "\nmode=credential-free (no provider configured) — this is the "
            "degradation path, not the acceptance run\n"
        )
        return 0 if report.ok else 1

    configured = asyncio.run(run_configured_journey(muse_bin))
    sys.stdout.write(format_report(configured.report) + "\n")
    sys.stdout.write(
        f"\nmode=provider-configured baseUrl={configured.base_url}"
        f" catalogGets={configured.catalog_gets}"
        f" scriptedToolCalls={configured.scripted_tool_calls}\n"
    )
    return 0 if configured.report.ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
