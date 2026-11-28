/**
 * AETHER OS — AEP-20.1 Interactive Windows Desktop Verifier
 *
 * Uses Win32 user32.dll (GetProcessWindowStation, GetThreadDesktop, GetUserObjectInformationW)
 * and kernel32.dll (ProcessIdToSessionId) to verify the agent runs in WinSta0\Default
 * inside an interactive user session (> 0). Fails closed on any mismatch or API error.
 */

import { execFile } from "node:child_process";

export const EXPECTED_WINDOW_STATION = "WinSta0";
export const EXPECTED_DESKTOP = "Default";

const WIN32_DESKTOP_QUERY = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class AetherAgentDesk {
  [DllImport("user32.dll")] public static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint dwThreadId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] public static extern uint GetCurrentProcessId();
  [DllImport("kernel32.dll")] public static extern bool ProcessIdToSessionId(uint dwProcessId, out uint pSessionId);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);
}
'@ -ErrorAction Stop
$ws = [AetherAgentDesk]::GetProcessWindowStation()
$dt = [AetherAgentDesk]::GetThreadDesktop([AetherAgentDesk]::GetCurrentThreadId())
$sbWs = New-Object System.Text.StringBuilder 256
$sbDt = New-Object System.Text.StringBuilder 256
$n1 = 0; $n2 = 0
$okWs = [AetherAgentDesk]::GetUserObjectInformation($ws, 2, $sbWs, 256, [ref]$n1)
$okDt = [AetherAgentDesk]::GetUserObjectInformation($dt, 2, $sbDt, 256, [ref]$n2)
[uint32]$sid = 0
$okSid = [AetherAgentDesk]::ProcessIdToSessionId([AetherAgentDesk]::GetCurrentProcessId(), [ref]$sid)
if (-not ($okWs -and $okDt -and $okSid)) { exit 2 }
@{ windowStation=$sbWs.ToString(); desktop=$sbDt.ToString(); sessionId=$sid } | ConvertTo-Json -Compress
`.trim();

/**
 * Evaluates parsed desktop identity fields against WinSta0\Default requirements.
 */
export function evaluateDesktopIdentity(info) {
  if (!info || typeof info !== "object") {
    return {
      verified: false,
      code: "DESKTOP_VERIFICATION_FAILED",
      message: "Missing Windows desktop verification payload.",
    };
  }

  const windowStation = typeof info.windowStation === "string" ? info.windowStation.trim() : "";
  const desktop = typeof info.desktop === "string" ? info.desktop.trim() : "";
  const sessionId = Number.isInteger(info.sessionId) ? info.sessionId : null;

  if (!windowStation || !desktop || sessionId === null) {
    return {
      verified: false,
      code: "DESKTOP_VERIFICATION_FAILED",
      windowStation,
      desktop,
      sessionId,
      message: "Incomplete Windows desktop verification response.",
    };
  }

  if (sessionId <= 0 || windowStation !== EXPECTED_WINDOW_STATION || desktop !== EXPECTED_DESKTOP) {
    return {
      verified: false,
      code: "SESSION_MISMATCH",
      windowStation,
      desktop,
      sessionId,
      message: `Interactive desktop required (${EXPECTED_WINDOW_STATION}\\${EXPECTED_DESKTOP}, session > 0); observed ${windowStation}\\${desktop} (session ${sessionId}).`,
    };
  }

  return {
    verified: true,
    code: "OK",
    windowStation,
    desktop,
    sessionId,
    message: `Verified interactive desktop ${windowStation}\\${desktop} (session ${sessionId}).`,
  };
}

/**
 * Verifies the current process executes on the interactive Windows desktop (WinSta0\Default).
 */
export function verifyInteractiveDesktop({
  platform = process.platform,
  execFileFn = execFile,
  timeoutMs = 4000,
} = {}) {
  if (platform !== "win32") {
    return Promise.resolve({
      verified: false,
      code: "UNSUPPORTED_PLATFORM",
      windowStation: null,
      desktop: null,
      sessionId: null,
      message: `Windows Desktop Agent requires win32; observed '${platform}'.`,
    });
  }

  return new Promise((resolve) => {
    execFileFn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", WIN32_DESKTOP_QUERY],
      { timeout: timeoutMs },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          return resolve({
            verified: false,
            code: "DESKTOP_VERIFICATION_FAILED",
            windowStation: null,
            desktop: null,
            sessionId: null,
            message: err?.message ? `Desktop API query failed: ${err.message}` : "Desktop API query returned empty output.",
          });
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve(evaluateDesktopIdentity(parsed));
        } catch {
          resolve({
            verified: false,
            code: "DESKTOP_VERIFICATION_FAILED",
            windowStation: null,
            desktop: null,
            sessionId: null,
            message: "Desktop API query returned invalid JSON.",
          });
        }
      }
    );
  });
}
