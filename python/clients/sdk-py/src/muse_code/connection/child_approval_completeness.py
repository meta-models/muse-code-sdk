"""Connection-fixed validation for explicitly negotiated child completeness."""

from __future__ import annotations

from typing import Any, Callable


class ChildApprovalCompleteness:
    """Validate the reply before it reaches a consumer or a later wire frame."""

    def __init__(self) -> None:
        self._negotiated: bool | None = None

    def validator(
        self, method: str, params: dict[str, Any] | None
    ) -> Callable[[dict[str, Any]], str | None]:
        capabilities = params.get("capabilities") if params is not None else None
        requested = (
            isinstance(capabilities, dict)
            and capabilities.get("childApprovalCompleteness") is True
        )

        def validate(result: dict[str, Any]) -> str | None:
            if method == "initialize" and self._negotiated is None:
                self._negotiated = (
                    requested and result.get("childApprovalCompleteness") is True
                )
            elif self._negotiated and method in (
                "approval/listPending",
                "session/read",
                "session/resume",
            ):
                children = result.get("incompleteChildApprovals")
                if not isinstance(children, list) or not all(
                    isinstance(child, dict)
                    and isinstance(child.get("sessionId"), str)
                    and isinstance(child.get("subagentId"), str)
                    for child in children
                ):
                    return (
                        "incompleteChildApprovals must be an array with string "
                        "sessionId and subagentId on each child"
                    )
            return None

        return validate
