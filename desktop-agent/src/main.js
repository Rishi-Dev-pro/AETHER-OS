/**
 * AETHER OS — AEP-20.1 Desktop Agent Standalone Entrypoint
 */

import { createDesktopAgent } from "./agentLifecycle.js";

const agent = createDesktopAgent({ registerSignals: true });
const startup = await agent.start();

console.log(JSON.stringify(startup));

if (!startup.ok) {
  await agent.shutdown("startup_failed");
  process.exit(1);
}

// Keep the verified interactive agent process alive cleanly until SIGINT/SIGTERM
const keepAlive = setInterval(() => {}, 60_000);
const origShutdown = agent.shutdown;
process.once("SIGINT", async () => {
  clearInterval(keepAlive);
  await origShutdown("SIGINT");
  process.exit(0);
});
process.once("SIGTERM", async () => {
  clearInterval(keepAlive);
  await origShutdown("SIGTERM");
  process.exit(0);
});
