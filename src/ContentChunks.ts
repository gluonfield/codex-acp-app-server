import type {ContentBlock} from "@agentclientprotocol/sdk/unstable";
import type {MessagePhase} from "./app-server/MessagePhase";
import type {UpdateSessionEvent} from "./ACPSessionConnection";
import {AIR_MESSAGE_PHASE_KEY, airOnlyMeta} from "./AirExtension";
import {ASSISTANT_META, type ClientCapabilities} from "./tool-calls/ClientCapabilities";

type AcpMeta = Record<string, unknown>;

export function createMessagePhaseMeta(
    phase: MessagePhase | null, capabilities: ClientCapabilities, replace = false,
): AcpMeta | undefined {
    if (!phase && !replace) return undefined;
    if (capabilities.assistantItems) {
        return {[ASSISTANT_META]: {...(phase ? {phase} : {}), ...(replace ? {replace} : {})}};
    }
    return airOnlyMeta(capabilities.airClient, AIR_MESSAGE_PHASE_KEY, phase);
}

export function createUserMessageChunk(content: ContentBlock, messageId?: string, meta?: AcpMeta): UpdateSessionEvent {
    if (messageId) {
        return {
            sessionUpdate: "user_message_chunk",
            messageId,
            content,
            ...(meta ? { _meta: meta } : {}),
        };
    }
    return {
        sessionUpdate: "user_message_chunk",
        content,
        ...(meta ? { _meta: meta } : {}),
    };
}

export function createAgentMessageChunk(content: ContentBlock, messageId?: string, meta?: AcpMeta): UpdateSessionEvent {
    if (messageId) {
        return {
            sessionUpdate: "agent_message_chunk",
            messageId,
            content,
            ...(meta ? { _meta: meta } : {}),
        };
    }
    return {
        sessionUpdate: "agent_message_chunk",
        content,
        ...(meta ? { _meta: meta } : {}),
    };
}

export function createAgentThoughtChunk(content: ContentBlock, messageId?: string, meta?: AcpMeta): UpdateSessionEvent {
    if (messageId) {
        return {
            sessionUpdate: "agent_thought_chunk",
            messageId,
            content,
            ...(meta ? { _meta: meta } : {}),
        };
    }
    return {
        sessionUpdate: "agent_thought_chunk",
        content,
        ...(meta ? { _meta: meta } : {}),
    };
}

export function createAgentTextMessageChunk(text: string, messageId?: string, meta?: AcpMeta): UpdateSessionEvent {
    return createAgentMessageChunk({type: "text", text}, messageId, meta);
}

export function createAgentTextThoughtChunk(text: string, messageId?: string, meta?: AcpMeta): UpdateSessionEvent {
    return createAgentThoughtChunk({type: "text", text}, messageId, meta);
}
