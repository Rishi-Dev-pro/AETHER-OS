/**
 * AETHER OS — AEP-20.1 Desktop Agent Lifecycle & Single-Instance Guard
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { verifyInteractiveDesktop } from "./desktopVerifier.js";

export const AgentState = Object.freeze({
  STOPPED: "STOPPED",
  STARTING: "STARTING",
  READY: "READY",
  FAILED: "FAILED",
  STOPPING: "STOPPING",
});

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

/**
 * Creates a fail-closed desktop agent lifecycle controller.
 */
export function createDesktopAgent({
  agentId = `agent_${randomUUID().slice(0, 8)}`,
  lockFilePath = path.join(os.tmpdir(), "aether-desktop-agent.lock"),
  platform = process.platform,
  verifyDesktop = () => verifyInteractiveDesktop({ platform }),
  pid = process.pid,
  pidAlive = isPidAlive,
  registerSignals = false,
} = {}) {
  let state = AgentState.STOPPED;
  let sessionInfo = null;
  let lastError = null;
  let startedAt = null;
  let lockOwned = false;
  let signalCleanup = null;

  const releaseLock = () => {
    if (!lockOwned) return;
    lockOwned = false;
    try {
      const existing = fs.readFileSync(lockFilePath, "utf8").trim();
      const parsed = JSON.parse(existing);
      if (parsed?.pid === pid && parsed?.agentId === agentId) {
        fs.unlinkSync(lockFilePath);
      }
    } catch {
      // ignore already-removed or unreadable lock
    }
  };

  const acquireLock = () => {
    try {
      const fd = fs.openSync(lockFilePath, "wx");
      try {
        fs.writeFileSync(fd, JSON.stringify({ agentId, pid, createdAt: Date.now() }));
      } finally {
        fs.closeSync(fd);
      }
      lockOwned = true;
      return { ok: true };
    } catch (err) {
      if (err?.code !== "EEXIST") {
        return { ok: false, code: "LOCK_ERROR", message: err?.message || "Failed to acquire instance lock" };
      }
      try {
        const raw = fs.readFileSync(lockFilePath, "utf8").trim();
        const existing = JSON.parse(raw);
        if (existing?.pid && existing.pid !== pid && pidAlive(existing.pid)) {
          return {
            ok: false,
            code: "DUPLICATE_INSTANCE",
            message: `Another desktop agent instance is already running (PID ${existing.pid}).`,
          };
        }
        // Stale lock from dead process: replace atomically
        fs.unlinkSync(lockFilePath);
        const fd = fs.openSync(lockFilePath, "wx");
        try {
          fs.writeFileSync(fd, JSON.stringify({ agentId, pid, createdAt: Date.now() }));
        } finally {
          fs.closeSync(fd);
        }
        lockOwned = true;
        return { ok: true };
      } catch (innerErr) {
        return {
          ok: false,
          code: "DUPLICATE_INSTANCE",
          message: innerErr?.message || "Desktop agent instance lock conflict.",
        };
      }
    }
  };

  const bindSignals = () => {
    if (!registerSignals || signalCleanup) return;
    const onSignal = () => { void shutdown("signal"); };
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
    signalCleanup = () => {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      signalCleanup = null;
    };
  };

  const start = async () => {
    if (state === AgentState.READY) {
      return { ok: true, state, agentId, sessionInfo };
    }
    if (state === AgentState.STARTING) {
      return { ok: false, state, agentId, error: "ALREADY_STARTING", message: "Agent startup already in progress." };
    }

    state = AgentState.STARTING;
    lastError = null;
    sessionInfo = null;

    if (platform !== "win32") {
      state = AgentState.FAILED;
      lastError = "UNSUPPORTED_PLATFORM";
      return { ok: false, state, agentId, error: lastError, message: `Unsupported platform '${platform}'.` };
    }

    const lock = acquireLock();
    if (!lock.ok) {
      state = AgentState.FAILED;
      lastError = lock.code;
      return { ok: false, state, agentId, error: lock.code, message: lock.message };
    }

    let verification;
    try {
      verification = await verifyDesktop();
    } catch (err) {
      verification = {
        verified: false,
        code: "DESKTOP_VERIFICATION_FAILED",
        message: err?.message || "Desktop verification threw unexpectedly.",
      };
    }

    if (!verification?.verified) {
      releaseLock();
      state = AgentState.FAILED;
      lastError = verification?.code || "SESSION_MISMATCH";
      return {
        ok: false,
        state,
        agentId,
        error: lastError,
        message: verification?.message || "Interactive desktop verification failed.",
        details: verification,
      };
    }

    sessionInfo = Object.freeze({
      windowStation: verification.windowStation,
      desktop: verification.desktop,
      sessionId: verification.sessionId,
    });
    startedAt = Date.now();
    state = AgentState.READY;
    bindSignals();

    return { ok: true, state, agentId, sessionInfo };
  };

  const shutdown = async (reason = "requested") => {
    if (state === AgentState.STOPPED || state === AgentState.STOPPING) {
      releaseLock();
      signalCleanup?.();
      state = AgentState.STOPPED;
      return { ok: true, state, agentId, reason, idempotent: true };
    }
    state = AgentState.STOPPING;
    signalCleanup?.();
    releaseLock();
    sessionInfo = null;
    state = AgentState.STOPPED;
    return { ok: true, state, agentId, reason, idempotent: false };
  };

  const getStatus = () =>
    Object.freeze({
      agentId,
      state,
      pid,
      sessionInfo,
      lastError,
      startedAt,
    });

  return { start, shutdown, getStatus };
}
