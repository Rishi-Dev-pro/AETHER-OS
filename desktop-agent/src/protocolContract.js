/**
 * AETHER OS — AEP-20.1 Desktop Agent Internal Protocol Contract (Schema Only)
 */

export const AGENT_PROTOCOL_VERSION = "1.0";

export const AGENT_OPERATIONS = Object.freeze(new Set([
  "hello",
  "execute",
  "cancel",
  "health",
  "shutdown",
]));

const SAFE_ID = /^[a-zA-Z0-9_.:-]{1,128}$/;

/**
 * Validates an inbound agent protocol message envelope.
 */
export function validateAgentMessage(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { isValid: false, error: "Message must be a non-null object" };
  }
  const { protocolVersion, agentId, actionId, timestamp, operation, payload } = raw;

  if (protocolVersion !== AGENT_PROTOCOL_VERSION) {
    return { isValid: false, error: `Unsupported protocolVersion: '${String(protocolVersion)}'` };
  }
  if (typeof agentId !== "string" || !SAFE_ID.test(agentId)) {
    return { isValid: false, error: "Invalid or missing agentId" };
  }
  if (typeof actionId !== "string" || !SAFE_ID.test(actionId)) {
    return { isValid: false, error: "Invalid or missing actionId" };
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    return { isValid: false, error: "Invalid or missing timestamp" };
  }
  if (typeof operation !== "string" || !AGENT_OPERATIONS.has(operation)) {
    return { isValid: false, error: `Unsupported operation: '${String(operation)}'` };
  }
  if (payload !== undefined && (payload === null || typeof payload !== "object" || Array.isArray(payload))) {
    return { isValid: false, error: "Optional payload must be a plain object" };
  }

  return {
    isValid: true,
    message: Object.freeze({
      protocolVersion,
      agentId,
      actionId,
      timestamp,
      operation,
      ...(payload !== undefined ? { payload: Object.freeze({ ...payload }) } : {}),
    }),
  };
}

/**
 * Creates a standardized frozen agent response envelope.
 */
export function createAgentResponse({
  agentId,
  actionId,
  operation,
  success,
  message = "",
  data = undefined,
  error = undefined,
  timestamp = Date.now(),
}) {
  return Object.freeze({
    protocolVersion: AGENT_PROTOCOL_VERSION,
    agentId,
    actionId,
    operation,
    success: Boolean(success),
    message: String(message || (success ? "OK" : "FAILED")),
    timestamp,
    ...(data !== undefined ? { data } : {}),
    ...(error !== undefined ? { error } : {}),
  });
}
