import {RequestError} from "@agentclientprotocol/sdk/unstable";
import type {ExperimentalTurnContext} from "./CodexAppServerClient";
import {isRecord} from "./permissions/json";

export const TURN_CONTEXT_META = "jaz.dev/turnContext";

export function turnContextParams(context: unknown): ExperimentalTurnContext {
    if (context == null) {
        return {};
    }
    if (!isRecord(context)) {
        throw RequestError.invalidParams(undefined, `${TURN_CONTEXT_META} must be an object`);
    }
    const additionalContext: NonNullable<ExperimentalTurnContext["additionalContext"]> = {};
    for (const kind of ["application", "untrusted"] as const) {
        const value = context[kind];
        if (value === undefined) {
            continue;
        }
        if (typeof value !== "string") {
            throw RequestError.invalidParams(undefined, `${TURN_CONTEXT_META}.${kind} must be a string`);
        }
        if (value !== "") {
            additionalContext[`jaz.${kind}`] = {kind, value};
        }
    }
    return Object.keys(additionalContext).length === 0 ? {} : {additionalContext};
}
