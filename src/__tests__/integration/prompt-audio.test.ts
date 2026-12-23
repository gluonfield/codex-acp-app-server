import {expect, it} from "vitest";
import {agentText, connectAndLogin, describeIntegration, spawnAgent, stopAll} from "./integration-fixture";
import {startMockResponsesServer, textResponse} from "./mock-responses-server";

describeIntegration("ACP v1 audio prompt", () => {
    it("passes an attached WAV through Codex to Responses and returns the streamed answer", async () => {
        const mock = await startMockResponsesServer();
        const agent = await spawnAgent();
        try {
            await connectAndLogin(agent, mock.baseUrl);
            const model = "gpt-6.3-astra";
            const {sessionId} = await agent.connection.request("session/new", {
                cwd: agent.workspaceDir, mcpServers: [], configOptions: [{configId: "model", value: model}],
            });
            const data = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
            mock.enqueue(textResponse("Received"));
            const response = await agent.connection.request("session/prompt", {sessionId, prompt: [
                {type: "text", text: "Listen"},
                {type: "audio", mimeType: "audio/wav", data},
            ]});
            expect(response.stopReason).toBe("end_turn");
            expect(mock.promptRequests).toMatchObject([{model, input: expect.arrayContaining([
                expect.objectContaining({role: "user", content: expect.arrayContaining([
                    {type: "input_text", text: "Listen"},
                    {type: "input_audio", audio_url: "data:audio/wav;base64," + data},
                ])}),
            ])}]);
            expect(agentText(agent, sessionId)).toBe("Received");
        } finally {
            await stopAll(agent, mock);
        }
    });
});
