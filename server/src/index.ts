import { createServer } from "node:http";
import { createApp } from "./api/app.js";
import { createAuthProvider } from "./auth/createAuthProvider.js";
import { SessionStore } from "./auth/sessions.js";
import { loadConfig } from "./config/config.js";
import { attachWebSocket } from "./realtime/websocket.js";
import { Services } from "./services/Services.js";
import { createStorage } from "./storage/createStorage.js";
import { createMailer } from "./mail/Mailer.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const storage = await createStorage(config);
  const services = new Services(storage, {
    passwordMinLength: config.auth.local.passwordMinLength,
    roleMapping: config.auth.roleMapping,
    authMode: config.auth.mode,
    allowSignUp: config.auth.local.allowSignUp,
    passwordLinkHours: config.auth.local.passwordLinkHours,
    mailer: createMailer(config.mail),
  });
  if (config.auth.mode === "local" && !config.mail)
    console.log("No mail server configured (mail): invitation emails are written to this log");
  // One-off: plan-level links become links per reference (idempotent).
  const converted = await services.links.convertPlanLevelLinks();
  if (converted > 0) console.log(`Converted ${converted} plan-level link(s) to links per task`);
  // One-off: links stored per activity network become dependencies of their WBS.
  const networkLinks = await services.wbs.convertNetworkLinks();
  if (networkLinks > 0)
    console.log(`Converted ${networkLinks} activity network link(s) to WBS dependencies`);
  // One-off: WBS elements get placements; work packages are shared by every WBS.
  const placed = await services.wbs.convertToPlacements();
  if (placed > 0)
    console.log(`Converted ${placed} WBS element(s) to shared work packages and placements`);
  // One-off: a project's first created WBS becomes its master WBS.
  const masters = await services.wbs.chooseMasters();
  if (masters > 0) console.log(`Chose the master WBS of ${masters} project(s)`);
  const provider = createAuthProvider(config.auth, services.users);
  const sessions = new SessionStore(config.auth.local.sessionTimeoutMinutes);
  const app = createApp({ services, provider, sessions, config });
  const server = createServer(app);
  attachWebSocket(server, {
    services,
    sessions,
    allowedOrigins: config.server.allowedOrigins,
    allowFileClient: config.server.allowFileClient,
  });

  server.listen(config.server.port, () => {
    const backend =
      config.backend === "file" ? `file (${config.file.path})` : `sql (${config.sql.dialect})`;
    console.log(
      `Planning server on http://localhost:${config.server.port} — backend: ${backend}, auth: ${config.auth.mode}`,
    );
    if (config.mcp.enabled)
      console.log(`MCP endpoint: http://localhost:${config.server.port}${config.mcp.path}`);
  });

  const shutdown = () => {
    server.close(() => void storage.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
