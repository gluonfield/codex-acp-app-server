import {afterEach, describe, expect, it, vi} from "vitest";
import {
    agentMessageDelta, connectSession, createThread, createTurn, itemCompleted, itemStarted,
    type PromptSession, sessionId, settle, turnCompleted, turnId, turnStarted, userMessageItem,
} from "./v2-prompt-harness";
import {expectConformingV2SessionUpdates} from "./v2-session-update-guard";

describe("assistant item delivery", () => {
    let closeClient: () => void;

    afterEach(() => {
        closeClient?.();
        vi.clearAllMocks();
        expectConformingV2SessionUpdates();
    });

    it.each([1, 2] as const)("projects negotiated assistant items live and on replay over ACP v%i", async version => {
        const capabilities = {_meta: {"jaz.dev/assistant": true, jetbrains: {air: {version: 1}}}};
        const options = version === 1 ? {v1ClientCapabilities: capabilities} : {clientCapabilities: capabilities};
        const client = await connectSession(version, options);
        closeClient = () => client.connection.close();
        const response = client.sendPrompt([{type: "text", text: "Hello"}]);
        await vi.waitFor(() => expect(client.turnStartParams).toHaveLength(1));
        client.emit(turnStarted());
        const clientId = client.turnStartParams[0]!["clientUserMessageId"] as string | undefined;
        client.emit(itemCompleted(userMessageItem(clientId ?? null)));
        const reasoning = {type: "reasoning" as const, id: "reason", summary: ["Public", "summary"], content: ["Private"]};
        client.emit({method: "item/reasoning/textDelta", params: {
            threadId: sessionId, turnId, itemId: reasoning.id, delta: "Private", contentIndex: 0,
        }});
        client.emit(itemCompleted(reasoning));
        const privateOnly = {...reasoning, id: "internal", summary: []};
        client.emit(itemCompleted(privateOnly));
        const item = {
            type: "agentMessage" as const, id: "finding", text: "Three invoices are overdue.",
            phase: "partial_answer" as const, moderation: null, memoryCitation: null, delivery: null, questions: null,
        };
        client.emit(itemStarted({...item, text: "", phase: null}));
        client.emit(agentMessageDelta("Two", turnId, item.id));
        client.emit(itemCompleted(item));
        const removed = {...item, id: "retracted", phase: null, text: ""};
        client.emit(itemStarted(removed));
        client.emit(agentMessageDelta("Draft", turnId, removed.id));
        client.emit(itemCompleted(removed));
        client.emit(turnCompleted());
        await response;
        await client.promptRunFinished();
        await settle();
        const chunks = (session: PromptSession) => session.transcript.flatMap(entry => "sessionUpdate" in entry ? [entry.sessionUpdate] : [])
            .filter(update => update.sessionUpdate === "agent_message_chunk" || update.sessionUpdate === "agent_thought_chunk");
        const summary = {sessionUpdate: "agent_thought_chunk", messageId: "reason", content: {type: "text", text: "Public\n\nsummary"}};
        const answer = {sessionUpdate: "agent_message_chunk", messageId: item.id, content: {type: "text", text: item.text}};
        expect(chunks(client)).toEqual([
            summary, {...answer, content: {type: "text", text: "Two"}},
            {...answer, _meta: {"jaz.dev/assistant": {phase: item.phase, replace: true}}},
            {...answer, messageId: removed.id, content: {type: "text", text: "Draft"}},
            {...answer, messageId: removed.id, content: {type: "text", text: ""}, _meta: {"jaz.dev/assistant": {replace: true}}},
        ]);
        client.connection.close();
        const restored = await connectSession(version, options);
        closeClient = () => restored.connection.close();
        const thread = {...createThread(), turns: [{
            ...createTurn("completed"), itemsView: "full" as const, items: [reasoning, privateOnly, item, removed],
        }]};
        restored.setCodexResponse("thread/resume", async () => ({thread, model: "gpt-5", modelProvider: "openai",
            reasoningEffort: "medium", serviceTier: null, turnsBackwardsCursor: null}));
        restored.setCodexResponse("thread/read", async () => ({thread}));
        if (version === 2) {
            await restored.request("session/resume", {sessionId, cwd: "/workspace", replayFrom: {type: "start"}});
        } else {
            await restored.request("session/load", {sessionId, cwd: "/workspace", mcpServers: []});
        }
        await settle();
        expect(chunks(restored)).toEqual([summary, {...answer, _meta: {"jaz.dev/assistant": {phase: item.phase}}}]);
    });
});
