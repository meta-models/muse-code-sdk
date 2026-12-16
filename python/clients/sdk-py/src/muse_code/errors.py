"""Typed errors shared by the stores and the facade.

They live here rather than in ``facade/`` because the stores raise them too,
and a store importing from the facade would invert the layering. Typed
rather than bare ``Exception`` because each names a STATE an embedder must
branch on; the only alternative is matching message text, which silently
turns those strings into the package's contract.

Port of the TypeScript SDK's error family.
"""

from __future__ import annotations

from typing import Literal


class MuseSessionDiscardedError(Exception):
    """The session was discarded after an ephemeral host's abnormal death.

    Raised when the operation attempted would either resurrect the discarded
    session or replay one of its ``commandId``\\ s against a new host.
    """


class MuseSessionClosedError(Exception):
    """The session closed while this turn was still open.

    The host sends no ``turn/completed`` for a turn whose session it unloaded:
    a session fail-stopped because its journal writer failed closes with
    ``reason`` ``"journalError"`` and nothing more. ``reason`` is the close's
    wire word, kept verbatim (an open enum: a newer host's word is kept as
    sent). ``session/resume`` reopens the session.
    """

    def __init__(self, session_id: str, reason: str) -> None:
        super().__init__(
            f"session {session_id} closed ({reason}) before this turn ended; "
            "resume the session to continue"
        )
        self.session_id = session_id
        self.reason = reason


class MuseForeignSessionError(Exception):
    """An event whose ``sessionId`` names a different session than the one folding it."""


GapFillFailureReason = Literal["noConnection", "pageFailed", "pageStalled"]
"""Why one gap splice-fill did not complete.

Each arm names a different owner (this SDK's own composition, the transport,
the host), because the repair differs:

- ``noConnection``: the ``Session`` was built fold-only, so it has no seam
  to page through. Composition, not a runtime fault.
- ``pageFailed``: a ``view/page`` round trip failed, or answered with a
  frame this session may not fold. ``cause`` carries it.
- ``pageStalled``: the walk made no progress — a page that neither carried
  events nor ended the view, or a ``nextCursor`` that did not advance. The
  wire is an external boundary and this is the only bound on the walk; an
  attempt cap would silently truncate a legitimate long fill.
"""


class MuseGapFillError(Exception):
    """A gap the client could not fill.

    REPORTED to the session's gap-error callback, never raised across the
    pump: the fill is driven from a notification, so an escaping exception
    would land in the consumer's event pump with nothing to catch it. Typed
    because the hole it names is a STATE a consumer must branch on — the
    fold stays not-current until a later recovery, and ``(after, next)``
    names exactly what is missing.

    Attributes:
        reason: Which owner failed (see ``GapFillFailureReason``).
        after: The gap's lower bound, verbatim and opaque.
        next: The gap's upper bound, verbatim and opaque.
    """

    def __init__(
        self,
        reason: GapFillFailureReason,
        after: str,
        next: str,  # noqa: A002 - the wire member's own name
        cause: BaseException | None = None,
    ) -> None:
        """Builds the error; ``cause`` chains like ``raise ... from cause``.

        Args:
            reason: Which owner failed.
            after: The gap's lower bound cursor.
            next: The gap's upper bound cursor.
            cause: The underlying failure for the ``pageFailed`` arm.
        """
        super().__init__(f"view/gap ({after}, {next}) could not be filled: {reason}")
        self.reason: GapFillFailureReason = reason
        self.after: str = after
        self.next: str = next
        if cause is not None:
            self.__cause__ = cause


class PermissionProfileNotApplied(Exception):
    """A required session-start permission-profile selection the client could
    not prove applied: the start result carried no ``permissionState``, and
    the ``session/read`` read-back served a different profile — or none at
    all. Never a silent default: the session stays open and the caller
    decides (set/retry or close) via ``session_id``, with no auto-close and
    no auto-set.

    Attributes:
        requested: The profile id the caller required.
        served: The committed profile id the read-back served, or None when
            unknown.
        session_id: The open session, so the caller can set, retry, or close it.
    """

    def __init__(self, requested: str, served: str | None, session_id: str) -> None:
        """Builds the refusal.

        Args:
            requested: The profile id the caller required.
            served: The committed profile id served, or None when unknown.
            session_id: The open session's id.
        """
        served_text = "unknown" if served is None else repr(served)
        super().__init__(
            f"required permissionProfile {requested!r} was not applied:"
            f" the committed selection is {served_text} (session {session_id})"
        )
        self.requested: str = requested
        self.served: str | None = served
        self.session_id: str = session_id



class MuseFacadeOwnedMethodError(Exception):
    """``MuseClient.command`` or ``MuseClient.request`` was asked to send a
    method whose state the facade owns. Sending it raw would bypass that
    state, so it is refused before anything is written; use the facade verb
    instead.

    Attributes:
        method: The refused wire method.
    """

    def __init__(self, method: str) -> None:
        """Builds the refusal.

        Args:
            method: The refused wire method.
        """
        super().__init__(
            f"{method} is sent by the facade itself and cannot go through "
            "MuseClient.command or MuseClient.request; use the facade verb that "
            "owns it"
        )
        self.method: str = method


class MuseCapabilityNotGrantedError(Exception):
    """A session open asked for something the host did not grant on this
    connection: today, per-session MCP servers (``config["mcpServers"]``)
    without the ``sessionMcp`` capability. Refused before anything is sent;
    the client stays usable, and an open without that request still goes
    through.

    Attributes:
        capability: The capability the request needs.
        method: The wire method that was refused.
    """

    def __init__(self, capability: str, method: str, reason: str) -> None:
        """Builds the refusal.

        Args:
            capability: The capability the request needs.
            method: The wire method that was refused.
            reason: Why the grant is missing.
        """
        super().__init__(f"{method} was not sent: {reason}")
        self.capability: str = capability
        self.method: str = method

ValidationSeam = Literal["initializeResult", "spawnOptions"]
"""Which validating pydantic seam refused its input.

The two ruled validation seams: the inbound ``InitializeResult`` frame parse and the spawn
options. Each arm names a different owner — ``initializeResult`` is the
host's frame (a protocol-level malformation), ``spawnOptions`` is the
caller's construction bug — so an embedder branches here to decide whether
to blame its own inputs or the discovered host.
"""


class MuseValidationError(ValueError):
    """A validating seam rejected its input through pydantic.

    Raised instead of a bare ``isinstance`` failure, an ``AttributeError``/
    ``KeyError``, or a silent partial object — that is the ruled contract for
    these seams. Wraps pydantic's ``ValidationError``, which rides as
    ``__cause__`` and in the message. A ``ValueError`` by inheritance for
    the same reason pydantic's own ``ValidationError`` is one: the spawn
    boundary's pre-existing out-of-range refusal was a ``ValueError``, and
    a consumer catching that must keep working.

    Attributes:
        seam: Which validating seam refused (see :data:`ValidationSeam`).
    """

    def __init__(self, seam: ValidationSeam, cause: Exception) -> None:
        """Builds the typed wrapper; ``cause`` chains like ``raise ... from``.

        Args:
            seam: Which validating seam refused.
            cause: The underlying ``pydantic.ValidationError``.
        """
        described = (
            "initialize result frame"
            if seam == "initializeResult"
            else "spawn options"
        )
        super().__init__(f"malformed {described}: {cause}")
        self.seam: ValidationSeam = seam
        self.__cause__ = cause


COMPATIBILITY_PAGE_URL = "https://meta-models.github.io/muse-code-sdk/latest/compatibility/"
"""The developer-docs compatibility page the discovery errors cite.

The Python row there is the customer-facing statement of the supported
Python floor, the host version + schema fingerprint per wheel, and the exact
pydantic pin; host-discovery failures point at it.
"""


class MuseHostDiscoveryError(Exception):
    """No MSP host binary could be found.

    The wheel is UNBUNDLED: the SDK discovers an installed ``muse``
    and never carries one. Raised BEFORE any process is spawned.
    """


class MuseHostMismatchError(Exception):
    """The discovered host serves a schema this SDK was not built against.

    The ruled posture: at ``initialize``, a fingerprint mismatch
    FAILS with an exact message naming the served and required fingerprints,
    the host's self-reported version, and the compatibility page whose
    Python row states the compatible host version per wheel. By default
    there is no bypass — the posture is owner-directed and deliberately
    stricter than the protocol's warning-only rule for the TS facade. The
    one opt-in exception is ``tolerate_additive_schema=True``, which
    connects across an additive difference and raises
    :class:`MuseSchemaCompatibilityError` for a declared breaking one.

    Attributes:
        served: The fingerprint the host advertised.
        pinned: The fingerprint this SDK requires.
        host_version: The host's self-reported ``serverInfo.version``, when
            the handshake carried one.
    """

    def __init__(
        self,
        served: str,
        pinned: str,
        host_version: str | None = None,
        *,
        required_host_version: str,
    ) -> None:
        """Builds the exact, page-citing failure.

        Args:
            served: ``InitializeResult.schema.fingerprint``.
            pinned: ``muse_code.EXPECTED_SCHEMA_FINGERPRINT``.
            host_version: ``serverInfo.version`` from the handshake result.
            required_host_version: The generated
                ``muse_code_msp.REQUIRED_HOST_VERSION`` — derived at import
                through the vendored resolver and kept honest by the regen
                gate, never hand-typed.
                Required, not defaulted: the contract names the exact version, so
                a version-less message is not a state this error can carry.
        """
        version_note = (
            f" (host version {host_version})" if host_version is not None else ""
        )
        super().__init__(
            f"the muse host{version_note} serves schema fingerprint {served} "
            f"but this muse-code-sdk requires {pinned}; "
            f"install host version {required_host_version} — "
            "see the compatibility page's Python "
            f"row: {COMPATIBILITY_PAGE_URL}"
        )
        self.served: str = served
        self.pinned: str = pinned
        self.host_version: str | None = host_version
        self.required_host_version: str = required_host_version


class MuseSchemaCompatibilityError(MuseHostMismatchError):
    """The host's schema is a declared breaking change from this SDK's.

    Raised only with ``tolerate_additive_schema=True``, when the served
    fingerprint differs AND the host declares a different compatibility
    epoch. ``initialized`` was never sent and the spawned host was closed
    before this error propagated. A :class:`MuseHostMismatchError`, so code
    that handles the default refusal handles this one too.

    Attributes:
        served_epoch: The compatibility epoch the host declared.
        pinned_epoch: The compatibility epoch this SDK was built against.
    """

    def __init__(
        self,
        served: str,
        pinned: str,
        host_version: str | None = None,
        *,
        required_host_version: str,
        served_epoch: int,
        pinned_epoch: int,
    ) -> None:
        """Builds the exact, page-citing refusal naming both epochs.

        Args:
            served: ``InitializeResult.schema.fingerprint``.
            pinned: ``muse_code.EXPECTED_SCHEMA_FINGERPRINT``.
            host_version: ``serverInfo.version`` from the handshake result.
            required_host_version: The generated
                ``muse_code_msp.REQUIRED_HOST_VERSION``.
            served_epoch: ``InitializeResult.schema.compatibilityEpoch``.
            pinned_epoch: ``muse_code.EXPECTED_SCHEMA_COMPATIBILITY_EPOCH``.
        """
        super().__init__(
            served, pinned, host_version, required_host_version=required_host_version
        )
        version_note = (
            f" (host version {host_version})" if host_version is not None else ""
        )
        self.args = (
            f"the muse host{version_note} serves schema fingerprint {served} at "
            f"compatibility epoch {served_epoch}, a declared breaking change from the "
            f"schema this muse-code-sdk was built against ({pinned}, epoch "
            f"{pinned_epoch}); the host was closed. Install host version "
            f"{required_host_version} — see the compatibility page's Python row: "
            f"{COMPATIBILITY_PAGE_URL}",
        )
        self.served_epoch: int = served_epoch
        self.pinned_epoch: int = pinned_epoch
