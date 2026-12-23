import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CodexAcpServer } from '../../CodexAcpServer';
import * as acp from '@agentclientprotocol/sdk/unstable';
import { createMockConnections } from './test-utils';
import {deferred} from '../acp-test-utils';
import {getCodexAuthMethods} from "../../CodexAuthMethod";
import {CodexAcpClient} from "../../CodexAcpClient";
import {CodexAppServerClient} from "../../CodexAppServerClient";
import packageJson from "../../../package.json";
import {createTestModel} from "../acp-test-utils";

describe('CodexACPAgent - initialize', () => {
    let agent: CodexAcpServer;
    let mockAcpConnection: any;
    let mockCodexConnection: any;

    beforeEach(() => {
        const mocks = createMockConnections();
        mockAcpConnection = mocks.mockAcpConnection;
        mockCodexConnection = mocks.mockCodexConnection;
        const codexAppServerClient = new CodexAppServerClient(mockCodexConnection);
        const codexAcpClient = new CodexAcpClient(codexAppServerClient);
        agent = new CodexAcpServer(mockAcpConnection, codexAcpClient);
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('shares an in-flight Codex handshake and retries it after a failure', async () => {
        const first = deferred<never>();
        mockCodexConnection.sendRequest.mockReturnValueOnce(first.promise);
        const params = {protocolVersion: acp.PROTOCOL_VERSION};
        const attempts = Promise.allSettled([agent.initialize(params), agent.initialize(params)]);
        await vi.waitFor(() => expect(mockCodexConnection.sendRequest).toHaveBeenCalledTimes(1));
        first.reject(new Error("Codex unavailable"));
        expect((await attempts).map(result => result.status)).toEqual(["rejected", "rejected"]);
        await expect(agent.initialize(params)).resolves.toHaveProperty("protocolVersion", 1);
        expect(mockCodexConnection.sendRequest.mock.calls.filter(([method]: [string]) => method === "initialize")).toHaveLength(2);
    });

    it('should return protocol version and agent capabilities', async () => {
        const params: acp.InitializeRequest = {
            protocolVersion: acp.PROTOCOL_VERSION
        };
        const result = await agent.initialize(params);
        expect(result).toEqual({
            protocolVersion: acp.PROTOCOL_VERSION,
            agentInfo: {
                name: packageJson.name,
                title: "Codex",
                version: packageJson.version,
            },
            agentCapabilities: {
                auth: {
                    logout: {},
                    status: {},
                },
                providers: {},
                quota: {},
                loadSession: true,
                promptCapabilities: {
                    embeddedContext: true,
                    audio: true,
                    image: true
                },
                sessionCapabilities: {
                    options: {},
                    resume: {},
                    list: {},
                    close: {},
                    delete: {},
                    fork: {},
                    title: {},
                    additionalDirectories: {},
                    systemPrompt: {},
                },
                mcpCapabilities: {
                    acp: false,
                    http: true,
                    sse: false,
                },
                _meta: {
                    authStatus: {},
                },
            },
            authMethods: getCodexAuthMethods(),
            _meta: {
                steering: {
                    supported: true,
                    waitForCompletion: true,
                },
                sessionRead: {
                    supported: true,
                },
            },
        });
    });

    it.each([1, 2] as const)("omits the options capability for JetBrains 2026.1 on v%s", async version => {
        const info = {name: "JetBrains.WebStorm", version: "2026.1.1"};
        const session = version === 1
            ? (await agent.initialize({protocolVersion: 1, clientInfo: info})).agentCapabilities?.sessionCapabilities
            : (await agent.initializeV2({protocolVersion: 2, info})).capabilities?.session;
        expect(session).not.toHaveProperty("options");
    });

    it('should advertise the AIR extension only to AIR', async () => {
        const result = await agent.initialize({
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: {_meta: {jetbrains: {air: {version: 1, capabilities: []}}}},
        });
        expect(result._meta).toEqual({
            steering: {
                supported: true,
                waitForCompletion: true,
            },
            sessionRead: {
                supported: true,
            },
            jetbrains: {
                air: {
                    version: 1,
                    goal: {
                        version: 1,
                        controlMethod: "_session/goal",
                        actions: ["set", "pause", "resume", "clear"],
                    },
                    capabilities: ["sessionFailure", "diffPatch", "agentFileChangeReport", "customInstructions", "nativeSubagentSessions", "asyncTasks", "recommendedValue", "rawInputRendering", "planContentDelta", "codexHooks", "modelList", "knownModels"],
                },
            },
        });
    });

    it('enables experimental thread settings without requesting attestation', async () => {
        await agent.initialize({
            protocolVersion: acp.PROTOCOL_VERSION,
            clientCapabilities: {
                elicitation: { form: {}, url: {} },
            },
        });

        expect(mockCodexConnection.sendRequest).toHaveBeenCalledWith("initialize", expect.objectContaining({
            capabilities: {
                experimentalApi: true,
                requestAttestation: false,
            },
        }));
    });

    it('should advertise API key auth with the legacy metadata method', () => {
        expect(getCodexAuthMethods()).toEqual(expect.arrayContaining([
            expect.objectContaining({
                id: "api-key",
                _meta: {
                    "api-key": {
                        provider: "openai",
                    },
                },
            }),
        ]));
        expect(getCodexAuthMethods()).not.toEqual(expect.arrayContaining([
            expect.objectContaining({type: "env_var"}),
            expect.objectContaining({id: "codex-api-key"}),
            expect.objectContaining({id: "openai-api-key"}),
        ]));
    });

    it('should advertise ChatGPT device code auth only when the client supports URL elicitation', () => {
        const withUrlElicitation = getCodexAuthMethods({elicitation: {url: {}}})
            .map((method) => method.id);
        expect(withUrlElicitation).toContain("chat-gpt-device-code");

        const withoutUrlElicitation = getCodexAuthMethods({elicitation: {form: {}}})
            .map((method) => method.id);
        expect(withoutUrlElicitation).not.toContain("chat-gpt-device-code");
    });

    it('should not advertise ChatGPT auth when browser auth is disabled', () => {
        const methodIds = getCodexAuthMethods(null, {NO_BROWSER: "1"} as NodeJS.ProcessEnv)
            .map((method) => method.id);

        expect(methodIds).not.toContain("chat-gpt");
        expect(methodIds).toEqual(expect.arrayContaining(["api-key"]));
    });

    it('does not advertise Codex account auth for an explicit custom provider', async () => {
        const mocks = createMockConnections();
        const appServer = new CodexAppServerClient(mocks.mockCodexConnection);
        const client = new CodexAcpClient(appServer, {model_provider: "openrouter"});
        const customProviderAgent = new CodexAcpServer(mocks.mockAcpConnection, client);

        const result = await customProviderAgent.initialize({
            protocolVersion: acp.PROTOCOL_VERSION,
        });

        expect(result.authMethods).toEqual([]);
        expect(result.agentCapabilities?.auth).toBeUndefined();
        await expect(client.readAuthRequirement()).resolves.toEqual({required: false, account: null});
        expect(mocks.mockCodexConnection.sendRequest).not.toHaveBeenCalledWith(
            "account/read",
            expect.anything(),
        );
        await expect(client.logout()).rejects.toThrow(
            "Codex logout is unavailable for model provider openrouter",
        );
    });

    it('does not inherit OpenAI model capabilities for a custom provider', async () => {
        const mocks = createMockConnections();
        const appServer = new CodexAppServerClient(mocks.mockCodexConnection);
        const listModels = vi.spyOn(appServer, "listModels").mockResolvedValue({
            data: [createTestModel({id: "custom"})],
            nextCursor: null,
        });

        const exact = new CodexAcpClient(appServer, {model_provider: "openrouter"}, undefined, undefined, {
            id: "custom",
            displayName: "Custom",
            description: null,
            contextWindow: 128_000,
            inputModalities: ["text"],
            reasoningEfforts: ["high"],
            defaultReasoningEffort: "high",
        });
        await expect(exact.fetchAvailableModels()).resolves.toEqual([
            expect.objectContaining({
                id: "custom",
                inputModalities: ["text"],
                supportedReasoningEfforts: [{
                    reasoningEffort: "high",
                    description: "high reasoning effort",
                }],
                defaultReasoningEffort: "high",
            }),
        ]);
        expect(listModels).not.toHaveBeenCalled();

        const openAiApiKey = new CodexAcpClient(appServer, {model_provider: "openai-api-key"});
        await expect(openAiApiKey.fetchAvailableModels()).resolves.toEqual([
            expect.objectContaining({id: "custom"}),
        ]);
        expect(listModels).toHaveBeenCalledOnce();
    });

    it('keeps exact custom-provider metadata for a restarted app-server', () => {
        const client = new CodexAcpClient(new CodexAppServerClient(createMockConnections().mockCodexConnection), {model_provider: "openrouter"}, undefined, undefined, {
            id: "custom",
            displayName: "Custom",
            description: null,
            contextWindow: 128_000,
            inputModalities: ["text"],
            reasoningEfforts: [],
            defaultReasoningEffort: null,
        });

        const restarted = client.withAppServer(new CodexAppServerClient(createMockConnections().mockCodexConnection));

        expect(restarted.getModelContextWindow("custom")).toBe(128_000);
    });
});
