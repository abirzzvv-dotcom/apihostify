import type { IncomingMessage } from "node:http";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import type { Server } from "node:http";
import { subscribeToLogs, getInMemoryLogs } from "../services/logStore.js";
import { pool } from "../db/pool.js";
import { verifyToken } from "../middleware/authMiddleware.js";
import crypto from "node:crypto";
import { logger } from "../lib/logger.js";

async function verifyApiKey(rawKey: string): Promise<{ id: string; username: string } | null> {
  if (!rawKey.startsWith("txh_")) return null;
  const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
  const result = await pool.query(
    `SELECT u.id, u.username FROM api_keys ak
     JOIN users u ON ak.user_id = u.id
     WHERE ak.key_hash = $1`,
    [keyHash]
  );
  if (!result.rows.length) return null;
  return { id: result.rows[0].id, username: result.rows[0].username };
}

async function authenticate(token: string): Promise<{ id: string; username: string } | null> {
  try {
    return verifyToken(token);
  } catch {}
  return verifyApiKey(token);
}

export function setupWebSocket(server: Server): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", async (request: IncomingMessage, socket, head) => {
    const url = request.url ?? "";

    // Match /api/ws/logs/:projectId
    const match = url.match(/^\/api\/ws\/logs\/([a-f0-9-]+)(\?.*)?$/);
    if (!match) {
      socket.destroy();
      return;
    }

    const projectId = match[1];

    // Extract token from query string or Authorization header
    let token: string | null = null;
    const qs = new URLSearchParams(url.includes("?") ? url.split("?")[1] : "");
    token = qs.get("token");
    if (!token) {
      const authHeader = request.headers["authorization"];
      if (authHeader?.startsWith("Bearer ")) token = authHeader.slice(7);
    }

    if (!token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    const user = await authenticate(token);
    if (!user) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    // Verify project ownership
    try {
      const result = await pool.query(
        "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
        [projectId, user.id]
      );
      if (!result.rows.length) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
    } catch {
      socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws: WebSocket) => {
      wss.emit("connection", ws, request, projectId);
    });
  });

  wss.on("connection", (ws: WebSocket, _request: IncomingMessage, projectId: string) => {
    logger.info({ projectId }, "WebSocket log subscriber connected");

    // Send buffered logs first
    const buffered = getInMemoryLogs(projectId);
    for (const line of buffered) {
      ws.send(JSON.stringify(line));
    }

    // Subscribe to live logs
    const unsubscribe = subscribeToLogs(projectId, (line) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(line));
      }
    });

    ws.on("close", () => {
      unsubscribe();
      logger.info({ projectId }, "WebSocket log subscriber disconnected");
    });

    ws.on("error", () => {
      unsubscribe();
    });
  });
}
