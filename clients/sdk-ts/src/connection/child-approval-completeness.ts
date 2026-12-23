/** Connection-fixed validation for explicitly negotiated child completeness. */
export class ChildApprovalCompleteness {
  #negotiated: boolean | undefined;

  validator(
    method: string,
    params: Record<string, unknown> | undefined,
  ): (result: Record<string, unknown>) => string | undefined {
    const capabilities = params?.["capabilities"];
    const requested = isObject(capabilities) && capabilities["childApprovalCompleteness"] === true;
    return (result) => {
      if (method === "initialize" && this.#negotiated === undefined) {
        this.#negotiated = requested && result["childApprovalCompleteness"] === true;
      } else if (this.#negotiated && (
        method === "approval/listPending" || method === "session/read" || method === "session/resume"
      )) {
        const children = result["incompleteChildApprovals"];
        if (!Array.isArray(children) || !children.every((child: unknown) =>
          isObject(child) && typeof child["sessionId"] === "string" && typeof child["subagentId"] === "string"
        )) {
          return "incompleteChildApprovals must be an array with string sessionId and subagentId on each child";
        }
      }
      return undefined;
    };
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
