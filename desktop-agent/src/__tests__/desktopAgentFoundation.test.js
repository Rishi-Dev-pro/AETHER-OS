import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  evaluateDesktopIdentity,
  verifyInteractiveDesktop,
} from "../desktopVerifier.js";
import {
  createDesktopAgent,
  AgentState,
} from "../agentLifecycle.js";
import {
  AGENT_PROTOCOL_VERSION,
  validateAgentMessage,
  createAgentResponse,
} from "../protocolContract.js";

describe("AEP-20.1: Desktop Verifier (Mocked Unit Tests)", () => {
  it("1. verifies WinSta0\\Default in an interactive session (> 0)", async () => {
    const res = await verifyInteractiveDesktop({
      platform: "win32",
      execFileFn: (_file, _args, _opts, cb) => {
        cb(null, JSON.stringify({ windowStation: "WinSta0", desktop: "Default", sessionId: 7 }), "");
      },
    });
    assert.equal(res.verified, true);
    assert.equal(res.code, "OK");
    assert.equal(res.windowStation, "WinSta0");
    assert.equal(res.desktop, "Default");
    assert.equal(res.sessionId, 7);
  });

  it("2. rejects wrong window station", () => {
    const res = evaluateDesktopIdentity({ windowStation: "Service-0x0-3e7$", desktop: "Default", sessionId: 1 });
    assert.equal(res.verified, false);
    assert.equal(res.code, "SESSION_MISMATCH");
  });

  it("3. rejects wrong desktop (exebox-*) and Session 0", () => {
    const exebox = evaluateDesktopIdentity({ windowStation: "WinSta0", desktop: "exebox-ABC", sessionId: 7 });
    assert.equal(exebox.verified, false);
    assert.equal(exebox.code, "SESSION_MISMATCH");

    const session0 = evaluateDesktopIdentity({ windowStation: "WinSta0", desktop: "Default", sessionId: 0 });
    assert.equal(session0.verified, false);
    assert.equal(session0.code, "SESSION_MISMATCH");
  });

  it("4. fails closed on Windows API errors and invalid output", async () => {
    const apiErr = await verifyInteractiveDesktop({
      platform: "win32",
      execFileFn: (_file, _args, _opts, cb) => cb(new Error("Access denied"), "", ""),
    });
    assert.equal(apiErr.verified, false);
    assert.equal(apiErr.code, "DESKTOP_VERIFICATION_FAILED");

    const badJson = await verifyInteractiveDesktop({
      platform: "win32",
      execFileFn: (_file, _args, _opts, cb) => cb(null, "not-json", ""),
    });
    assert.equal(badJson.verified, false);
    assert.equal(badJson.code, "DESKTOP_VERIFICATION_FAILED");
  });

  it("5. fails closed on unsupported platforms", async () => {
    const linux = await verifyInteractiveDesktop({ platform: "linux" });
    assert.equal(linux.verified, false);
    assert.equal(linux.code, "UNSUPPORTED_PLATFORM");
  });
});

describe("AEP-20.1: Agent Lifecycle & Single-Instance Protection", () => {
  it("6. prevents READY state on startup verification failure and cleans up lock", async () => {
    const lockPath = path.join(os.tmpdir(), `aether-agent-test-${Date.now()}-fail.lock`);
    const agent = createDesktopAgent({
      agentId: "agent_test_fail",
      lockFilePath: lockPath,
      platform: "win32",
      verifyDesktop: async () => ({
        verified: false,
        code: "SESSION_MISMATCH",
        windowStation: "WinSta0",
        desktop: "exebox-TEST",
        sessionId: 7,
      }),
    });

    const startRes = await agent.start();
    assert.equal(startRes.ok, false);
    assert.equal(startRes.error, "SESSION_MISMATCH");
    assert.equal(agent.getStatus().state, AgentState.FAILED);
    assert.equal(fs.existsSync(lockPath), false);
  });

  it("7 & 8. transitions to READY on success and supports idempotent repeated shutdown", async () => {
    const lockPath = path.join(os.tmpdir(), `aether-agent-test-${Date.now()}-ok.lock`);
    const agent = createDesktopAgent({
      agentId: "agent_test_ok",
      lockFilePath: lockPath,
      platform: "win32",
      verifyDesktop: async () => ({
        verified: true,
        code: "OK",
        windowStation: "WinSta0",
        desktop: "Default",
        sessionId: 7,
      }),
    });

    const startRes = await agent.start();
    assert.equal(startRes.ok, true);
    assert.equal(agent.getStatus().state, AgentState.READY);
    assert.equal(fs.existsSync(lockPath), true);

    const stop1 = await agent.shutdown("test_done");
    assert.equal(stop1.ok, true);
    assert.equal(stop1.idempotent, false);
    assert.equal(agent.getStatus().state, AgentState.STOPPED);
    assert.equal(fs.existsSync(lockPath), false);

    const stop2 = await agent.shutdown("test_repeat");
    assert.equal(stop2.ok, true);
    assert.equal(stop2.idempotent, true);
    assert.equal(agent.getStatus().state, AgentState.STOPPED);
  });

  it("9. blocks duplicate live instances and replaces stale dead-PID locks", async () => {
    const lockPath = path.join(os.tmpdir(), `aether-agent-test-${Date.now()}-dup.lock`);
    fs.writeFileSync(lockPath, JSON.stringify({ agentId: "existing", pid: 99999, createdAt: Date.now() }));

    const blocked = createDesktopAgent({
      agentId: "agent_dup",
      lockFilePath: lockPath,
      platform: "win32",
      pid: 12345,
      pidAlive: (p) => p === 99999,
      verifyDesktop: async () => ({ verified: true, windowStation: "WinSta0", desktop: "Default", sessionId: 7 }),
    });
    const dupRes = await blocked.start();
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.error, "DUPLICATE_INSTANCE");

    // Stale lock (pidAlive returns false) is safely replaced
    const recovered = createDesktopAgent({
      agentId: "agent_rec",
      lockFilePath: lockPath,
      platform: "win32",
      pid: 12346,
      pidAlive: () => false,
      verifyDesktop: async () => ({ verified: true, windowStation: "WinSta0", desktop: "Default", sessionId: 7 }),
    });
    const recRes = await recovered.start();
    assert.equal(recRes.ok, true);
    assert.equal(recRes.state, AgentState.READY);
    await recovered.shutdown("cleanup");
  });
});

describe("AEP-20.1: Protocol Contract Validation", () => {
  it("10. validates versioned agent messages and formats responses", () => {
    const valid = validateAgentMessage({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      agentId: "agent_1",
      actionId: "act_1",
      timestamp: Date.now(),
      operation: "hello",
      payload: { client: "server" },
    });
    assert.equal(valid.isValid, true);
    assert.equal(valid.message.operation, "hello");

    assert.equal(validateAgentMessage({ protocolVersion: "2.0" }).isValid, false);
    assert.equal(validateAgentMessage({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      agentId: "agent_1",
      actionId: "act_1",
      timestamp: Date.now(),
      operation: "arbitrary_shell",
    }).isValid, false);

    const resp = createAgentResponse({
      agentId: "agent_1",
      actionId: "act_1",
      operation: "health",
      success: true,
      message: "READY",
    });
    assert.equal(resp.protocolVersion, "1.0");
    assert.equal(resp.success, true);
    assert.equal(Object.isFrozen(resp), true);
  });
});
