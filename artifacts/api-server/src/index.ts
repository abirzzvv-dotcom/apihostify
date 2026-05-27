import "dotenv/config";
import http from "node:http";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { runMigrations } from "./db/migrate.js";
import { setupWebSocket } from "./ws/logSocket.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function start() {
  try {
    await runMigrations();
  } catch (err) {
    logger.error({ err }, "Failed to run migrations, continuing anyway...");
  }

  const server = http.createServer(app);

  setupWebSocket(server);

  server.listen(port, () => {
    logger.info({ port }, "TermuxHost server listening");
  });

  server.on("error", (err) => {
    logger.error({ err }, "Server error");
    process.exit(1);
  });
}

start().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
