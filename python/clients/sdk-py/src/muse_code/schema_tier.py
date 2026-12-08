"""How a served schema reads against this SDK's pins: the compatibility tier.

A host that serves a different stable fingerprint also declares a
compatibility epoch. The same or no declared epoch means the difference is
additive, which a tolerant reader can work with; a different epoch means a
declared breaking change. :func:`classify_served_schema` reads that tier;
``initialize`` acts on it only when the caller passes
``tolerate_additive_schema=True`` (by default every mismatch fails with
:class:`~muse_code.errors.MuseHostMismatchError`).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Mapping, TypeGuard

SchemaTier = Literal["additive", "declared_breaking"]
"""``"additive"``: a different fingerprint at the same or no declared epoch.
``"declared_breaking"``: a different fingerprint at a different epoch."""

MAX_COMPATIBILITY_EPOCH = 4_294_967_295
"""The largest epoch a host can declare (an unsigned 32-bit integer)."""


def is_usable_epoch(value: object) -> TypeGuard[int]:
    """Whether a served ``compatibilityEpoch`` can be read for the tier.

    Args:
        value: The member's decoded JSON value.

    Returns:
        ``True`` for an integer from 0 to :data:`MAX_COMPATIBILITY_EPOCH`; a
        boolean is not an integer here.
    """
    return type(value) is int and 0 <= value <= MAX_COMPATIBILITY_EPOCH


@dataclass(frozen=True)
class SchemaMismatch:
    """A served stable fingerprint that differs from this SDK's, and its tier.

    Attributes:
        tier: The compatibility tier the epochs declare.
        served: The fingerprint the host serves.
        served_epoch: The epoch the host declares, or ``None`` when it
            declares none or one that cannot be read.
        pinned: The fingerprint this SDK was built against.
        pinned_epoch: The epoch of the schema this SDK was built against.
    """

    tier: SchemaTier
    served: str
    served_epoch: int | None
    pinned: str
    pinned_epoch: int

    @property
    def message(self) -> str:
        """One sentence naming both fingerprints, both epochs and the tier."""
        served_epoch = (
            "no compatibility epoch"
            if self.served_epoch is None
            else f"compatibility epoch {self.served_epoch}"
        )
        if self.tier == "additive":
            return (
                f"the muse host serves schema fingerprint {self.served} declaring "
                f"{served_epoch}; this muse-code-sdk was built against {self.pinned} "
                f"(epoch {self.pinned_epoch}), so the difference is additive"
            )
        return (
            f"the muse host serves schema fingerprint {self.served} declaring "
            f"{served_epoch}, a declared breaking change from the schema this "
            f"muse-code-sdk was built against ({self.pinned}, epoch {self.pinned_epoch})"
        )


class SchemaFingerprintWarning(UserWarning):
    """Issued when ``initialize`` connects across an additive schema difference.

    Only with ``tolerate_additive_schema=True``; by default the same
    difference fails ``initialize``.

    Attributes:
        mismatch: The served schema's reading.
    """

    def __init__(self, mismatch: SchemaMismatch) -> None:
        """Builds the warning from its mismatch.

        Args:
            mismatch: The additive-tier reading ``initialize`` connected on.
        """
        super().__init__(mismatch.message)
        self.mismatch: SchemaMismatch = mismatch


def classify_served_schema(schema: Mapping[str, object]) -> SchemaMismatch | None:
    """Reads a served schema against this SDK's fingerprint and epoch.

    Args:
        schema: The host's ``InitializeResult["schema"]`` member.

    Returns:
        ``None`` when the fingerprints are equal. Otherwise the mismatch: the
        additive tier when the served epoch equals this SDK's, is absent, or
        cannot be read, and the declared-breaking tier when it differs.
    """
    from . import EXPECTED_SCHEMA_COMPATIBILITY_EPOCH, EXPECTED_SCHEMA_FINGERPRINT

    served = schema.get("fingerprint")
    if served == EXPECTED_SCHEMA_FINGERPRINT:
        return None
    raw_epoch = schema.get("compatibilityEpoch")
    served_epoch: int | None = raw_epoch if is_usable_epoch(raw_epoch) else None
    breaking = served_epoch is not None and served_epoch != EXPECTED_SCHEMA_COMPATIBILITY_EPOCH
    return SchemaMismatch(
        tier="declared_breaking" if breaking else "additive",
        served=str(served),
        served_epoch=served_epoch,
        pinned=EXPECTED_SCHEMA_FINGERPRINT,
        pinned_epoch=EXPECTED_SCHEMA_COMPATIBILITY_EPOCH,
    )
