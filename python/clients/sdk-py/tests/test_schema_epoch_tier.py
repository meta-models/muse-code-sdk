"""The compatibility-epoch tier: opt-in, behind a setting that defaults to the strict gate.

By default a served fingerprint that differs from the SDK's pin fails
``initialize`` with ``MuseHostMismatchError`` and the served epoch is never
read. With ``tolerate_additive_schema`` on, the SDK reads the tier the host
declares: a different fingerprint at the same or no compatibility epoch is
additive (a ``SchemaFingerprintWarning``, and the connection proceeds); at a
different epoch it is declared-breaking (``MuseSchemaCompatibilityError``,
the host closed and ``initialized`` never sent). A served epoch that is not
an integer in the host's range cannot be read for the tier, so the setting
rejects it as a malformed result.

Every stub host records each method it receives, and writes a marker when
its stdin reaches end of file, so "no ``initialized``" and "closed before
the error arrived" are observed from the host's side, read before the test's
own cleanup closes anything. Causal, never
time-based: each await is capped only by the labelled failure bound.
"""

from __future__ import annotations

import asyncio
import json
import sys
import warnings
from pathlib import Path
from typing import Any

import pytest

import muse_code
import muse_code_msp
from muse_code import (
    EXPECTED_SCHEMA_COMPATIBILITY_EPOCH,
    EXPECTED_SCHEMA_FINGERPRINT,
    MuseClient,
    MuseClientSpawnOptions,
    MuseHostStartError,
    SchemaFingerprintWarning,
    SchemaMismatch,
    classify_served_schema,
)
from muse_code.connection import spawn_msp_connection
from muse_code.errors import (
    MuseHostMismatchError,
    MuseSchemaCompatibilityError,
    MuseValidationError,
)
from muse_code_msp._fingerprint import bundle_compatibility_epoch

from helpers_host_lifetime import FAILURE_CAP_S

OTHER_FINGERPRINT = "sha256:" + "0" * 64
EOF_MARKER = "<eof>"
UNUSABLE_EPOCHS: list[Any] = [None, True, -1, 1.5, "1", 4_294_967_296]
MAX_EPOCH = 4_294_967_295
CLIENT_INFO: Any = {"name": "pytest", "version": "0"}

_ABSENT = object()


def other_epoch() -> int:
    return EXPECTED_SCHEMA_COMPATIBILITY_EPOCH + 1


def served_schema(fingerprint: str, epoch: Any = _ABSENT) -> dict[str, Any]:
    schema: dict[str, Any] = {"fingerprint": fingerprint, "version": 1}
    if epoch is not _ABSENT:
        schema["compatibilityEpoch"] = epoch
    return schema


def recording_host(tmp_path: Path, schema: dict[str, Any]) -> tuple[Path, Path]:
    """A stub host answering ``initialize`` with ``schema``; returns (script, calls log)."""
    calls = tmp_path / "calls.log"
    result = {
        "schema": schema,
        "serverInfo": {"name": "stub", "version": "9.9.9"},
        "grantedCapabilities": [],
        "sessionDurability": "durable",
    }
    script = tmp_path / "stub_host.py"
    script.write_text(
        "import json, sys\n"
        f"calls = open({str(calls)!r}, 'a', buffering=1)\n"
        f"result = json.loads({json.dumps(result)!r})\n"
        "for line in sys.stdin:\n"
        "    message = json.loads(line)\n"
        "    calls.write(message.get('method', '?') + '\\n')\n"
        "    if message.get('method') == 'initialize':\n"
        "        sys.stdout.write(json.dumps({'jsonrpc': '2.0', 'id': message['id'], "
        "'result': result}) + '\\n')\n"
        "        sys.stdout.flush()\n"
        f"calls.write({EOF_MARKER!r} + '\\n')\n"
        "calls.close()\n"
    )
    return script, calls


def received(calls: Path) -> list[str]:
    return calls.read_text().splitlines() if calls.exists() else []


async def initialize(script: Path, calls: Path, **setting: Any) -> Any:
    """Runs one ``initialize``; a failure carries what the host had seen when it arrived.

    ``received_before_cleanup`` is read before this helper's own close, so it
    shows whether the SDK ended the host before raising.
    """
    handshake = await spawn_msp_connection(sys.executable, args=[str(script)], **setting)
    try:
        return await asyncio.wait_for(handshake.initialize({"clientInfo": CLIENT_INFO}), FAILURE_CAP_S)
    except BaseException as error:
        setattr(error, "received_before_cleanup", received(calls))
        await asyncio.wait_for(handshake.close(), FAILURE_CAP_S)
        raise


def test_the_bundle_epoch_derivation_refuses_an_unusable_root_member() -> None:
    def bundle(**root: Any) -> bytes:
        return json.dumps({"$schema": "x", "methods": {}, **root}).encode()

    with pytest.raises(ValueError, match=r"`compatibilityEpoch` is absent"):
        bundle_compatibility_epoch(bundle())
    with pytest.raises(ValueError, match=r"not valid JSON"):
        bundle_compatibility_epoch(b"not json")
    for not_an_object in (b"[]", b'["compatibilityEpoch"]'):
        with pytest.raises(ValueError, match=r"`compatibilityEpoch` is absent"):
            bundle_compatibility_epoch(not_an_object)
    for unusable in UNUSABLE_EPOCHS:
        with pytest.raises(ValueError, match=r"`compatibilityEpoch` is .* not an integer from 0 to 4294967295"):
            bundle_compatibility_epoch(bundle(compatibilityEpoch=unusable))
    assert bundle_compatibility_epoch(bundle(compatibilityEpoch=3)) == 3
    assert bundle_compatibility_epoch(bundle(compatibilityEpoch=MAX_EPOCH)) == MAX_EPOCH


def test_the_sdk_epoch_pin_is_the_generated_package_epoch() -> None:
    # The generated value against its bundle is proved where the bundle is
    # already read, in the fingerprint derivation suite.
    assert EXPECTED_SCHEMA_COMPATIBILITY_EPOCH == muse_code_msp.COMPATIBILITY_EPOCH
    assert "EXPECTED_SCHEMA_COMPATIBILITY_EPOCH" in muse_code.__all__


def test_the_classifier_reads_the_tier_from_fingerprint_and_epoch() -> None:
    assert classify_served_schema(served_schema(EXPECTED_SCHEMA_FINGERPRINT, other_epoch())) is None

    for epoch, served_epoch in [
        (EXPECTED_SCHEMA_COMPATIBILITY_EPOCH, EXPECTED_SCHEMA_COMPATIBILITY_EPOCH),
        (_ABSENT, None),
        *[(unusable, None) for unusable in UNUSABLE_EPOCHS],
    ]:
        mismatch = classify_served_schema(served_schema(OTHER_FINGERPRINT, epoch))
        assert isinstance(mismatch, SchemaMismatch), epoch
        assert mismatch.tier == "additive", epoch
        assert mismatch.served_epoch == served_epoch, epoch

    breaking = classify_served_schema(served_schema(OTHER_FINGERPRINT, other_epoch()))
    assert isinstance(breaking, SchemaMismatch)
    assert breaking.tier == "declared_breaking"
    assert (breaking.served, breaking.served_epoch) == (OTHER_FINGERPRINT, other_epoch())
    assert (breaking.pinned, breaking.pinned_epoch) == (
        EXPECTED_SCHEMA_FINGERPRINT,
        EXPECTED_SCHEMA_COMPATIBILITY_EPOCH,
    )
    for named in (
        OTHER_FINGERPRINT,
        EXPECTED_SCHEMA_FINGERPRINT,
        f"compatibility epoch {other_epoch()}",
        f"epoch {EXPECTED_SCHEMA_COMPATIBILITY_EPOCH})",
    ):
        assert named in breaking.message

    # The top of the host's range is a usable epoch, read for the tier.
    largest = classify_served_schema(served_schema(OTHER_FINGERPRINT, MAX_EPOCH))
    assert largest is not None
    assert (largest.tier, largest.served_epoch) == ("declared_breaking", MAX_EPOCH)


@pytest.mark.asyncio
async def test_by_default_an_additive_mismatch_still_fails_and_the_epoch_is_never_read(
    tmp_path: Path,
) -> None:
    script, calls = recording_host(
        tmp_path, served_schema(OTHER_FINGERPRINT, EXPECTED_SCHEMA_COMPATIBILITY_EPOCH)
    )
    with pytest.raises(MuseHostMismatchError) as caught:
        await initialize(script, calls)
    assert type(caught.value) is MuseHostMismatchError, "the default keeps the strict gate's own error"
    assert getattr(caught.value, "received_before_cleanup") == ["initialize", EOF_MARKER]

    for unusable in UNUSABLE_EPOCHS:
        host_dir = tmp_path / f"pinned-{unusable!r}"
        host_dir.mkdir()
        script, calls = recording_host(host_dir, served_schema(EXPECTED_SCHEMA_FINGERPRINT, unusable))
        spawned = await initialize(script, calls)
        await asyncio.wait_for(spawned.close(), FAILURE_CAP_S)
        assert received(calls)[:2] == ["initialize", "initialized"], unusable


@pytest.mark.asyncio
async def test_tolerating_connects_to_a_matching_host_without_a_warning(tmp_path: Path) -> None:
    for epoch in (EXPECTED_SCHEMA_COMPATIBILITY_EPOCH, other_epoch(), MAX_EPOCH, _ABSENT):
        host_dir = tmp_path / ("absent" if epoch is _ABSENT else f"epoch-{epoch}")
        host_dir.mkdir()
        script, calls = recording_host(host_dir, served_schema(EXPECTED_SCHEMA_FINGERPRINT, epoch))
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            spawned = await initialize(script, calls, tolerate_additive_schema=True)
        await asyncio.wait_for(spawned.close(), FAILURE_CAP_S)
        assert not [w for w in caught if issubclass(w.category, SchemaFingerprintWarning)], epoch
        assert received(calls)[:2] == ["initialize", "initialized"], epoch


@pytest.mark.asyncio
async def test_only_true_turns_the_setting_on(tmp_path: Path) -> None:
    # A stray string from a config file, such as "false", leaves the strict gate on.
    script, calls = recording_host(
        tmp_path, served_schema(OTHER_FINGERPRINT, EXPECTED_SCHEMA_COMPATIBILITY_EPOCH)
    )
    stray: Any = "false"
    with pytest.raises(MuseHostMismatchError) as caught:
        await initialize(script, calls, tolerate_additive_schema=stray)
    assert type(caught.value) is MuseHostMismatchError


@pytest.mark.asyncio
async def test_tolerating_connects_on_the_additive_tier_with_one_warning(tmp_path: Path) -> None:
    for epoch in (EXPECTED_SCHEMA_COMPATIBILITY_EPOCH, _ABSENT):
        host_dir = tmp_path / ("equal" if epoch is not _ABSENT else "absent")
        host_dir.mkdir()
        script, calls = recording_host(host_dir, served_schema(OTHER_FINGERPRINT, epoch))
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            spawned = await initialize(script, calls, tolerate_additive_schema=True)
        await asyncio.wait_for(spawned.close(), FAILURE_CAP_S)
        tier_warnings = [w for w in caught if issubclass(w.category, SchemaFingerprintWarning)]
        assert len(tier_warnings) == 1, [str(w.message) for w in caught]
        warning = tier_warnings[0].message
        assert isinstance(warning, SchemaFingerprintWarning)
        assert warning.mismatch.tier == "additive"
        assert OTHER_FINGERPRINT in str(warning)
        assert received(calls)[:2] == ["initialize", "initialized"]


@pytest.mark.asyncio
async def test_tolerating_refuses_the_declared_breaking_tier_and_closes_the_host_first(
    tmp_path: Path,
) -> None:
    script, calls = recording_host(tmp_path, served_schema(OTHER_FINGERPRINT, other_epoch()))
    with pytest.raises(MuseSchemaCompatibilityError) as caught:
        await initialize(script, calls, tolerate_additive_schema=True)
    error = caught.value
    assert getattr(error, "received_before_cleanup") == ["initialize", EOF_MARKER], (
        "closed before the error arrived, no initialized"
    )
    assert isinstance(error, MuseHostMismatchError)
    assert (error.served, error.served_epoch) == (OTHER_FINGERPRINT, other_epoch())
    assert (error.pinned, error.pinned_epoch) == (
        EXPECTED_SCHEMA_FINGERPRINT,
        EXPECTED_SCHEMA_COMPATIBILITY_EPOCH,
    )
    message = str(error)
    for named in (
        OTHER_FINGERPRINT,
        EXPECTED_SCHEMA_FINGERPRINT,
        f"compatibility epoch {other_epoch()}",
        f"epoch {EXPECTED_SCHEMA_COMPATIBILITY_EPOCH}",
        "host version 9.9.9",
    ):
        assert named in message


@pytest.mark.asyncio
async def test_tolerating_rejects_an_unusable_served_epoch_as_a_malformed_result(
    tmp_path: Path,
) -> None:
    for fingerprint in (EXPECTED_SCHEMA_FINGERPRINT, OTHER_FINGERPRINT):
        for unusable in UNUSABLE_EPOCHS:
            host_dir = tmp_path / f"{fingerprint[-4:]}-{unusable!r}"
            host_dir.mkdir()
            script, calls = recording_host(host_dir, served_schema(fingerprint, unusable))
            with pytest.raises(MuseValidationError) as caught:
                await initialize(script, calls, tolerate_additive_schema=True)
            assert not isinstance(caught.value, MuseHostMismatchError)
            assert caught.value.seam == "initializeResult"
            assert getattr(caught.value, "received_before_cleanup") == ["initialize", EOF_MARKER], (
                fingerprint,
                unusable,
            )


@pytest.mark.asyncio
async def test_client_spawn_forwards_the_setting(tmp_path: Path) -> None:
    def options(script: Path, **setting: Any) -> MuseClientSpawnOptions:
        return MuseClientSpawnOptions(
            muse_bin=sys.executable, args=[str(script)], client_info=CLIENT_INFO, **setting
        )

    breaking_dir = tmp_path / "breaking"
    breaking_dir.mkdir()
    script, _ = recording_host(breaking_dir, served_schema(OTHER_FINGERPRINT, other_epoch()))
    with pytest.raises(MuseSchemaCompatibilityError):
        await asyncio.wait_for(MuseClient.spawn(options(script, tolerate_additive_schema=True)), FAILURE_CAP_S)

    additive_dir = tmp_path / "additive"
    additive_dir.mkdir()
    script, _ = recording_host(
        additive_dir, served_schema(OTHER_FINGERPRINT, EXPECTED_SCHEMA_COMPATIBILITY_EPOCH)
    )
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", SchemaFingerprintWarning)
        client = await asyncio.wait_for(
            MuseClient.spawn(options(script, tolerate_additive_schema=True)), FAILURE_CAP_S
        )
    try:
        mismatch = classify_served_schema(client.initialize_result["schema"])
        assert mismatch is not None and mismatch.tier == "additive"
    finally:
        await asyncio.wait_for(client.close(), FAILURE_CAP_S)

    with pytest.raises(MuseHostMismatchError) as caught:
        await asyncio.wait_for(MuseClient.spawn(options(script)), FAILURE_CAP_S)
    assert type(caught.value) is MuseHostMismatchError, "the default does not tolerate"


@pytest.mark.asyncio
async def test_a_warning_filter_that_raises_keeps_the_warning_not_a_lost_host(tmp_path: Path) -> None:
    script, calls = recording_host(
        tmp_path, served_schema(OTHER_FINGERPRINT, EXPECTED_SCHEMA_COMPATIBILITY_EPOCH)
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error", SchemaFingerprintWarning)
        with pytest.raises(SchemaFingerprintWarning) as caught:
            await asyncio.wait_for(
                MuseClient.spawn(
                    MuseClientSpawnOptions(
                        muse_bin=sys.executable,
                        args=[str(script)],
                        client_info=CLIENT_INFO,
                        tolerate_additive_schema=True,
                    )
                ),
                FAILURE_CAP_S,
            )
    assert not isinstance(caught.value, MuseHostStartError)
    assert caught.value.mismatch.tier == "additive"
    assert received(calls) == ["initialize", EOF_MARKER]
