# AEP-20.1 — Windows Desktop Agent Foundation

**Milestone:** AEP-20.1  
**Status:** **COMPLETE** (Foundation implemented, `9/9` agent unit tests passed, `94/94` server regression tests passed, fail-closed `SESSION_MISMATCH` verified on real Windows `exebox-*`; live `WinSta0\Default` `READY` startup awaits manual run in user terminal)  
**Repository:** `D:\projects 2.0\main\AETHER-OS`

---

## 1. Architecture & Process Boundaries

- Created standalone Node.js ESM package `desktop-agent/` (`package.json`, zero external dependencies) completely decoupled from `server/`, `client/`, and `vision/`.
- No Named Pipe server, HMAC signing, replay store, backend-to-agent routing, or GUI actuation is included in AEP-20.1 (reserved for subsequent AEP-20 milestones).

---

## 2. Files Created & Modified

- `desktop-agent/package.json` (created) — ESM manifest (`aether-desktop-agent@0.1.0`), `start` and `test` scripts.
- `desktop-agent/src/desktopVerifier.js` (created) — Win32 desktop verification (`verifyInteractiveDesktop`, `evaluateDesktopIdentity`).
- `desktop-agent/src/protocolContract.js` (created) — Versioned internal schema (`AGENT_PROTOCOL_VERSION = "1.0"`, `validateAgentMessage`, `createAgentResponse`).
- `desktop-agent/src/agentLifecycle.js` (created) — State machine (`STOPPED`, `STARTING`, `READY`, `FAILED`, `STOPPING`), per-user lock file (`DUPLICATE_INSTANCE`), and idempotent shutdown.
- `desktop-agent/src/main.js` (created) — Standalone CLI entrypoint failing closed (`exit 1`) when verification fails.
- `desktop-agent/src/__tests__/desktopAgentFoundation.test.js` (created) — 9 deterministic unit tests.
- `docs/engineering/AETHER_ENGINEERING_PROTOCOL.md` (modified) — Added AEP-20.1 status to Section 7.
- `docs/engineering/AEP_20_1_DESKTOP_AGENT_FOUNDATION.md` (created).

---

## 3. Desktop Verification Mechanism & Windows APIs Used

- Uses `user32.dll` (`GetProcessWindowStation`, `GetThreadDesktop`, `GetUserObjectInformationW` with `UOI_NAME = 2`) and `kernel32.dll` (`GetCurrentThreadId`, `GetCurrentProcessId`, `ProcessIdToSessionId`).
- Requires **all three**: `windowStation === "WinSta0"`, `desktop === "Default"`, and `sessionId > 0`.
- Rejects `Service-0x0-*`, Session `0`, and `exebox-*` isolated desktops with `SESSION_MISMATCH`. Never uses `tasklist /V` or process existence as proof.

---

## 4. Lifecycle & Failure Behavior

- Transitions `STOPPED -> STARTING -> READY` **only** after `verifyInteractiveDesktop()` succeeds.
- On verification failure, unsupported platform, or `DUPLICATE_INSTANCE` (live PID in lock file), transitions to `FAILED`, releases any lock owned by self, and never enters `READY`.
- `shutdown()` is idempotent and cleans up the lock file and signal handlers (`SIGINT` / `SIGTERM`).

---

## 5. Protocol Contract (`1.0`)

- `validateAgentMessage()` enforces `protocolVersion: "1.0"`, `agentId`, `actionId`, positive integer `timestamp`, `operation` in `{hello, execute, cancel, health, shutdown}`, and optional plain-object `payload`.
- `createAgentResponse()` produces frozen, structured responses.

---

## 6. Automated & Runtime Verification Results

- **`AUTOMATED TESTED` — `desktop-agent` (`npm test`):** **9 passed, 0 failed, 0 skipped** (mocked Win32 APIs, platform checks, lock/duplicate-instance, idempotent shutdown, protocol contract).
- **`AUTOMATED TESTED` — `server` (`node --test` across 8 suites, test-only `JWT_SECRET`):** **94 passed, 0 failed, 0 skipped** (`task-1272`).
- **`WINDOWS RUNTIME VERIFIED` — Fail-Closed Guard (`node desktop-agent/src/main.js`):** Executed on Windows host from agent shell (`WinSta0\exebox-P3YVRI7X4FW5FOJTPZQX3QA5HW`, `sessionId: 7`); exited with `EXIT_CODE=1` and `{"ok":false,"state":"FAILED","error":"SESSION_MISMATCH",...}`.
- **`UNVERIFIED` — Live `READY` State on `WinSta0\Default`:** Cannot be observed from the agent's isolated `exebox-*` shell.

---

## 7. Manual Acceptance Procedure for Next Stage (`WinSta0\Default`)

1. Open a normal Windows Terminal / PowerShell on your interactive desktop (`WinSta0\Default`).
2. Run:
   ```powershell
   cd "D:\projects 2.0\main\AETHER-OS\desktop-agent"
   npm start
   ```
3. Confirm it prints `{"ok":true,"state":"READY",...,"sessionInfo":{"windowStation":"WinSta0","desktop":"Default","sessionId":...}}` and stays idle until `Ctrl+C` (`SIGINT`).
