import {EventEmitter} from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {PassThrough} from "node:stream";
import type {ChildProcessWithoutNullStreams} from "node:child_process";
import {afterEach, describe, expect, it, vi} from "vitest";
import {attachProcessLogs} from "../CodexJsonRpcConnection";
import * as stdio from "../StdUtils";
import {logger} from "../Logger";

function fakeProcess(transport = stdio, attach = attachProcessLogs) {
    const proc = new EventEmitter() as EventEmitter & {stdin: PassThrough; stdout: PassThrough; stderr: PassThrough};
    proc.stdin = new PassThrough();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    attach(proc as unknown as ChildProcessWithoutNullStreams);
    const received = vi.fn();
    transport.createJSONRPCReader(proc.stdout).listen(received);
    const writer = transport.createJSONRPCWriter(proc.stdin);
    const send = (message: object) => writer.write({jsonrpc: "2.0", ...message});
    return {proc, send, received};
}

describe("Codex JSON-RPC logs", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it("skips trace formatting and logging when disabled", async () => {
        vi.spyOn(logger, "enabled", "get").mockReturnValue(false);
        const log = vi.spyOn(logger, "log").mockImplementation(() => {});
        const {proc, send, received} = fakeProcess();
        await send({id: 1});
        proc.stdout.write('{"id":1,"result":{}}\n');
        proc.stderr.write("warning\n");
        expect(log).not.toHaveBeenCalled();
        expect(received).toHaveBeenCalledOnce();
        expect(proc.stdin.read().toString()).toBe('{"id":1}\n');
    });

    it("keeps audio out of both traces across split messages without changing delivery", async () => {
        vi.spyOn(logger, "enabled", "get").mockReturnValue(true);
        const log = vi.spyOn(logger, "log").mockImplementation(() => {});
        const {proc, send, received} = fakeProcess();
        const audio = {type: "audio", url: "data:audio/wav;base64,UklGRg=="};
        await send({input: [audio]});
        const wire = JSON.stringify({input: [audio]}) + "\n";
        expect(proc.stdin.read().toString()).toBe(wire);
        proc.stdout.write(wire.slice(0, -6));
        proc.stdout.write(wire.slice(-6));
        expect(received).toHaveBeenCalledWith({jsonrpc: "2.0", input: [audio]});
        expect(log.mock.calls).toEqual([["[IN] [audio omitted]\n"], ["[OUT] [audio omitted]\n"]]);
    });

    it("logs the same lines as before when logging is on", async () => {
        vi.spyOn(logger, "enabled", "get").mockReturnValue(true);
        const log = vi.spyOn(logger, "log").mockImplementation(() => {});
        const {proc, send} = fakeProcess();

        await send({id: 1});
        proc.stdout.emit("data", Buffer.from("{\"id\":1,\"result\":{}}\n"));
        proc.stderr.emit("data", Buffer.from("warning\n"));
        proc.emit("exit", 0);

        expect(log.mock.calls).toEqual([
            ["[IN] {\"id\":1}\n"],
            ["[OUT] {\"id\":1,\"result\":{}}\n"],
            ["[ERR] warning\n"],
            ["[EXIT] code: 0"],
        ]);
    });

    it("sends the MCP bearer header to Codex but redacts it from the trace", async () => {
        vi.spyOn(logger, "enabled", "get").mockReturnValue(true);
        const log = vi.spyOn(logger, "log").mockImplementation(() => {});
        const {proc, send} = fakeProcess();
        const wire = JSON.stringify({config: {mcp_servers: {tools: {http_headers: {Authorization: "Bearer test-only"}}}}}) + "\n";
        await send(JSON.parse(wire));

        expect(proc.stdin.read().toString()).toBe(wire);
        expect(log.mock.calls).toEqual([[`[IN] ${wire.replace("test-only", "[REDACTED]")}`]]);
    });

    it("writes the traffic to the log file when APP_SERVER_LOGS is set", async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), "app-server-logs-"));
        try {
            vi.stubEnv("APP_SERVER_LOGS", directory);
            vi.resetModules();
            const fresh = await import("../CodexJsonRpcConnection");
            const freshLogger = (await import("../Logger")).logger;
            expect(freshLogger.enabled).toBe(true);
            const {proc, send} = fakeProcess(await import("../StdUtils"), fresh.attachProcessLogs);

            await send({id: 1});
            proc.stdout.emit("data", Buffer.from("{\"id\":1,\"result\":{}}\n"));
            proc.stderr.emit("data", Buffer.from("warning\n"));
            proc.emit("exit", 0);

            const lines = fs.readFileSync(path.join(directory, "app-server.log"), "utf8").split("\n")
                .map(line => line.replace(/^\S+ \S+ /, "").replace(/ \{"pid":\d+\}$/, ""));
            expect(lines.slice(1)).toEqual(["[IN] {\"id\":1}", "", "[OUT] {\"id\":1,\"result\":{}}", "", "[ERR] warning", "", "[EXIT] code: 0", ""]);
        } finally {
            fs.rmSync(directory, {recursive: true, force: true});
        }
    });

    it("is off without APP_SERVER_LOGS", async () => {
        vi.stubEnv("APP_SERVER_LOGS", "");
        vi.resetModules();

        expect((await import("../Logger")).logger.enabled).toBe(false);
    });
});
