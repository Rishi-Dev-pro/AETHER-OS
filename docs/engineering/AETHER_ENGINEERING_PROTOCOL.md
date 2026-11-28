# AETHER OS — Engineering Protocol (AEP-01)

This document defines the permanent engineering workflow, rules, verification standards, Git protections, security invariants, and workspace hooks for AI-assisted development in **AETHER OS**.

---

## 1. Governance Structure & Recognized Antigravity Customizations

AETHER OS uses Antigravity's native workspace customization discovery:

| Artifact | Location | Activation | Purpose |
| --- | --- | --- | --- |
| Primary constitution | [`AGENTS.md`](../../AGENTS.md) | Always active (directory-scoped, no frontmatter) | Core engineering principles, 9-stage workflow, Git protection, security invariants, honest reporting |
| Architecture rule | [`.agents/rules/architecture-preservation.md`](../../.agents/rules/architecture-preservation.md) | `trigger: model_decision` | Active entry points, dormant module boundaries, process boundaries |
| Security rule | [`.agents/rules/security-boundaries.md`](../../.agents/rules/security-boundaries.md) | `trigger: model_decision` | Security Hardening Phase 01 invariants |
| Testing & verification rule | [`.agents/rules/testing-verification.md`](../../.agents/rules/testing-verification.md) | `trigger: model_decision` | Safe test commands, test doubles, evidence standards |
| Integration rule | [`.agents/rules/frontend-backend-integration.md`](../../.agents/rules/frontend-backend-integration.md) | `trigger: model_decision` | HTTP, Socket.IO, desktop action, vision wire format, env var alignment |
| Workspace hooks | [`.agents/hooks.json`](../../.agents/hooks.json) | Lifecycle events (`SessionStart`, `PreToolUse`, `PostToolUse`) | Preflight Git snapshot, destructive command guard, post-edit syntax check, verification logging |

---

## 2. Mandatory 9-Stage Milestone Workflow

Every future implementation task must follow these stages in order. **Never silently skip a stage.**

1. **PREFLIGHT** — Inspect `git status`, `git branch`, existing uncommitted/untracked changes, and repository health. Distinguish pre-existing user changes from task changes.
2. **DISCOVERY** — Read relevant files, trace callers/dependencies, and verify actual entry points, schemas, routes, events, and tests.
3. **PLAN** — Produce a file-by-file implementation and verification plan citing verified symbols and boundaries.
4. **APPROVAL** — Wait for explicit user approval before editing application source code.
5. **IMPLEMENTATION** — Apply small, scoped, reversible changes without unrelated refactoring or speculative abstractions.
6. **VERIFICATION** — Run targeted tests, regression tests, typechecks/builds, and runtime checks using safe test doubles.
7. **INDEPENDENT REVIEW** — Inspect the actual `git diff` and challenge every assumption, edge case, error path, and security boundary.
8. **DOCUMENTATION** — Update relevant milestone or architecture documentation with observed evidence only.
9. **FINAL REPORT** — State exactly what was completed, classify every result honestly, and list what remains open.

---

## 3. Permanent Rules & Enforcement Boundaries

### Technical Enforcement vs. Instruction-Level Enforcement

- **Technically enforced by hooks (`.agents/hooks.json`)**:
  - `pre-change-git-state` (`SessionStart`): Captures `HEAD`, branch, and `git status --porcelain=v1 --untracked-files=all` into `<artifactDirectoryPath>/pre-change-git-state.json` and injects a preflight summary.
  - `guard-destructive-commands` (`PreToolUse`, `run_command`):
    - Hard-denies (`decision: "deny"`) `git reset --hard`, `git clean`, and `git add .` / `git add -A` / `git add --all`.
    - Forces interactive prompt (`decision: "force_ask"`) for `git commit`, `git push`, `git merge`, `git rebase`, `git checkout --`, `git restore --`, and recursive deletion (`Remove-Item ... -Recurse`, `rm -rf`).
  - `post-edit-diagnostics` (`PostToolUse`, `edit_file|write_file`): Runs `node --check` on `server/**/*.js|mjs`, `ast.parse` on `vision/**/*.py`, and `JSON.parse` on `*.json`, logging results to `<artifactDirectoryPath>/post-edit-diagnostics.jsonl` without modifying repository files.
  - `record-verification` (`PostToolUse`, `run_command`): Logs verification command dispatches (`vitest`, `node --test`, `node --check`, `npm run build`, `npm run lint`, `tsc`, `eslint`, `py_compile`, `ast.parse`) to `<artifactDirectoryPath>/verification-log.jsonl` as `DISPATCHED` or `ERROR_AT_DISPATCH` with `completionObserved: false` (since `PostToolUse` fires when `run_command` returns/dispatches rather than when a backgrounded task exits).
- **Instruction-level enforcement (`AGENTS.md` and `.agents/rules/*.md`)**:
  - Inspect-before-implementing, verify-before-assuming, architecture preservation, 9-stage milestone workflow, security boundary preservation, and honest result classification are enforced as agent instructions (not technically blocked by hooks).
  - Note: `guard-destructive-commands` inspects `run_command` `CommandLine` strings via regex; obfuscated or indirect shell invocations remain governed by instruction-level rules and user permission prompts.

---

## 4. Verification Standards

### Verified Safe Commands

- **Client unit/integration (credential-free)**:
  ```powershell
  cd client
  .\node_modules\.bin\vitest.cmd run --exclude "**/live-execution-audit.test.ts" --exclude "**/live-provider.integration.test.ts"
  ```
- **Client typecheck & build**:
  ```powershell
  cd client && npm run build
  ```
- **Client lint** (compare against known baseline; introduce zero new findings):
  ```powershell
  cd client && npm run lint
  ```
- **Demo build**:
  ```powershell
  cd demo-frontend && npm run build
  ```
- **Server syntax check**:
  ```powershell
  node --check server/src/app.js
  ```
- **Server tests** (requires an explicit test-only `JWT_SECRET` >= 32 chars in the process environment; `server/src/config/env.js` fails closed without it):
  ```powershell
  cd server
  $env:JWT_SECRET = "<test-only-32+-char-secret>"
  node --test src/automation/__tests__/actionProtocol.test.js src/automation/__tests__/desktopActions.test.js src/__tests__/securityPhase01.test.js
  ```
- **Python vision syntax check**:
  ```powershell
  cd vision && python -B -c "import ast, pathlib; [ast.parse(f.read_bytes(), filename=str(f)) for f in pathlib.Path('.').rglob('*.py')]"
  ```

### Cross-Boundary Checklist

For every implementation task, verify as applicable:
1. Imports, exports, and TypeScript/JS module resolution.
2. Express route registration (`server/src/routes/index.routes.js`) and actual HTTP status/body behavior.
3. Socket.IO client/server event names and payload schemas (`socketEvents.js` <-> `client/src/services/socket.ts`).
4. Mongoose schema and query compatibility.
5. Environment variable names and loading locations (`server/src/config/env.js`, `client/vite.config.ts`, `runtime-environment.ts`).
6. AI provider request/response contracts (`providerBroker.js` <-> browser adapters).
7. Error handling, timeout/unknown-outcome semantics, and cleanup/lease release paths.
8. Browser console and network behavior for UI changes.
9. Final `git diff` and `git status`.

---

## 5. Security Invariants (Phase 01)

All future work must preserve the boundaries documented in [`docs/security/SECURITY_HARDENING_PHASE_01.md`](../security/SECURITY_HARDENING_PHASE_01.md):

1. **Socket authentication**: Signature, expiry, and Mongo-account verification; reject extra handshake auth fields and foreign origins; bind to `127.0.0.1`.
2. **Server-side identity ownership**: Single `AETHER_OWNER_ID`; disconnect sockets on expiry or logout.
3. **Desktop action authorization**: Server-side envelope, request ID, freshness, normalized args, replay cache, and single actuator slot.
4. **Approval challenge validation**: Sensitive actions require independent local-console approval bound to frozen request, identity, and connection; short-lived, single-use, fail-closed without interactive console.
5. **Camera ownership & isolation**: Single-connection lease, metadata-only by default, opt-in preview, volatile owner-only delivery, release on stop/disconnect/crash.
6. **Provider credential protection**: Keep `OPENAI_API_KEY`, `GROQ_API_KEY`, `NVIDIA_API_KEY` strictly server-side behind `providerBroker.js`; `client/vite.config.ts` uses `envPrefix: "AETHER_PUBLIC_"`.
7. **Role authorization & JWT**: Ordinary role assigned server-side; strong `JWT_SECRET` (>= 32 chars, generated locally via `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`, never committed or logged) required at startup; HTTP-only same-site cookies and POST logout revocation.
8. **Rate & concurrency limits**: Preserve HTTP body/rate limits, 32 KiB Socket.IO packet cap, binary rejection, per-event quotas, bounded per-address Socket.IO handshake rate limiting, and `childEnvironment.js` allowlisting.
9. **Process-local security stores (Phase 01)**: JWT revocation (`sessionIdentity.js`, cap `4096`), action replay (`actionAuthorization.js`, cap `2048`), and rate-limit (`rateLimit.js`, cap `1024`, `socketManager.js`, cap `1024`) stores are in-memory and process-local. They reset on server restart and do not share state across multiple worker processes; shared persistent storage is required before multi-process or multi-user deployment.

**Automated tests must never** trigger real Windows desktop actions, live webcam capture, production credentials, or destructive MongoDB operations.

---

## 6. How Future Agents Should Begin & Complete a Task

### Starting a Task
1. Confirm `AGENTS.md` and relevant `.agents/rules/*.md` are loaded.
2. Run **PREFLIGHT** (`git status --short`, `git branch --show-current`) and note any pre-existing user changes.
3. Run **DISCOVERY** by reading the exact target files and callers before proposing any edits.
4. Present the **PLAN** and wait for **APPROVAL** before modifying application code.

### Completing a Task
A task is complete only when:
1. All scoped changes are implemented without violating architecture, Git, or security invariants.
2. Targeted and regression checks have been executed **after the final edit** and observed passing (or blockers documented).
3. The final `git diff` and `git status` have been inspected, confirming pre-existing user changes remain intact.
4. Every claim in the final report is classified honestly as `IMPLEMENTED`, `AUTOMATED TESTED`, `MANUALLY VERIFIED`, `UNVERIFIED`, or `BLOCKED`.

---

## 7. Security Acceptance Milestone Status

- **AEP-07**: **AEP-07 — Automated Authorization Acceptance Complete; Live TTY Success Pending.** (See [`docs/engineering/AEP_07_INTERACTIVE_APPROVAL_RESULTS.md`](AEP_07_INTERACTIVE_APPROVAL_RESULTS.md).)
- **AEP-09.4**: **COMPLETE** — Application security findings remediation (`F-03`–`F-07`) implemented and regression-tested. (See [`docs/engineering/AEP_09_4_APPLICATION_SECURITY_REMEDIATION.md`](AEP_09_4_APPLICATION_SECURITY_REMEDIATION.md).)
- **AEP-09.5**: **PARTIALLY COMPLETE** — Upgraded `bcrypt@6.0.0` and `express@4.22.3` (`qs@6.16.2`), eliminating all production, critical, and high server vulnerabilities (`2` dev-only `nodemon`/`minimatch` moderate entries remain blocked upstream). (See [`docs/engineering/AEP_09_5_DEPENDENCY_RISK_RESOLUTION.md`](AEP_09_5_DEPENDENCY_RISK_RESOLUTION.md).)
- **AEP-10**: **PARTIALLY COMPLETE** — Final security regression & integration verification completed in audit-only mode (`83/83` server tests, `165/165` client files / `846/846` tests, client build, `19/19` Python AST, `0` client / `2` dev-only server advisories). Live cloud broker calls remain `BLOCKED` on empty API keys and live human-entered TTY `approve <uuid>` remains `UNVERIFIED`. (See [`docs/engineering/AEP_10_FINAL_SECURITY_VERIFICATION.md`](AEP_10_FINAL_SECURITY_VERIFICATION.md).)
- **AEP-20.1**: **COMPLETE (Foundation)** — Standalone `desktop-agent/` foundation implemented with `WinSta0\Default` verification, fail-closed `SESSION_MISMATCH`, single-instance lock, idempotent shutdown, and `v1.0` protocol contract (`9/9` agent tests, `94/94` server tests, fail-closed runtime verified on `exebox-*`; live `WinSta0\Default` `READY` run pending manual terminal acceptance). (See [`docs/engineering/AEP_20_1_DESKTOP_AGENT_FOUNDATION.md`](AEP_20_1_DESKTOP_AGENT_FOUNDATION.md).)
