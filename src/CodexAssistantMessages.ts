import type {UpdateSessionEvent} from "./ACPSessionConnection";
import {AgentMessageTextStream, renderAgentMessageText} from "./agent-message-text/AgentMessageText";
import type {AgentMessageDeltaNotification, ThreadItem} from "./app-server/v2";
import {createAgentTextMessageChunk, createMessagePhaseMeta} from "./ContentChunks";
import type {ClientCapabilities} from "./tool-calls/ClientCapabilities";

type Message = Extract<ThreadItem, {type: "agentMessage"}>;
type Pending = {
    phase: Message["phase"];
    stream?: AgentMessageTextStream;
    reported: string;
};

export class CodexAssistantMessages {
    private readonly pending = new Map<string, Pending>();

    start(item: Message): void {
        this.pending.set(item.id, {phase: item.phase, reported: ""});
    }

    delta(event: AgentMessageDeltaNotification, cwd: string, capabilities: ClientCapabilities): UpdateSessionEvent | null {
        let pending = this.pending.get(event.itemId);
        if (!pending) {
            pending = {phase: null, reported: ""};
            this.pending.set(event.itemId, pending);
        }
        pending.stream ??= new AgentMessageTextStream();
        const text = pending.stream.push(event.delta, cwd);
        if (capabilities.assistantItems) pending.reported += text;
        return messageChunk(event.itemId, text, pending.phase, capabilities);
    }

    complete(item: Message, cwd: string, capabilities: ClientCapabilities): UpdateSessionEvent | null {
        const pending = this.pending.get(item.id);
        this.pending.delete(item.id);
        if (!capabilities.assistantItems && pending?.stream) {
            return messageChunk(item.id, pending.stream.flush(cwd), item.phase, capabilities);
        }
        return completedMessage(item, cwd, capabilities, pending);
    }
}

export function completedMessage(
    item: Message, cwd: string, capabilities: ClientCapabilities, pending?: Pending,
): UpdateSessionEvent | null {
    const text = renderAgentMessageText(item.text, cwd);
    const previous = pending?.reported ?? "";
    const replace = previous.length > 0 && (pending?.phase !== item.phase || !text.startsWith(previous));
    return messageChunk(item.id, replace ? text : text.slice(previous.length), item.phase, capabilities, replace);
}

function messageChunk(
    id: string, text: string, phase: Message["phase"], capabilities: ClientCapabilities, replace = false,
): UpdateSessionEvent | null {
    if (!text && !replace) return null;
    return createAgentTextMessageChunk(text, id, createMessagePhaseMeta(phase, capabilities, replace));
}

export function reasoningParts(item: Extract<ThreadItem, {type: "reasoning"}>, capabilities: ClientCapabilities): string[] {
    if (capabilities.assistantItems) {
        const summary = item.summary.filter(Boolean).join("\n\n");
        return summary ? [summary] : [];
    }
    return item.summary.length > 0 ? item.summary : item.content;
}
