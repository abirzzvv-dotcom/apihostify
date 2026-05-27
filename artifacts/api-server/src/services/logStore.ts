import { pool } from "../db/pool.js";
import { logger } from "../lib/logger.js";

export interface LogLine {
  id: string;
  projectId: string;
  level: "info" | "warn" | "error" | "stdout" | "stderr";
  message: string;
  timestamp: Date;
}

type LogListener = (line: LogLine) => void;

const MAX_IN_MEMORY_LINES = 500;

// In-memory circular buffer per project
const inMemoryLogs = new Map<string, LogLine[]>();
const listeners = new Map<string, Set<LogListener>>();

export function subscribeToLogs(projectId: string, fn: LogListener): () => void {
  if (!listeners.has(projectId)) {
    listeners.set(projectId, new Set());
  }
  listeners.get(projectId)!.add(fn);
  return () => {
    listeners.get(projectId)?.delete(fn);
  };
}

export async function appendLog(
  projectId: string,
  level: LogLine["level"],
  message: string
): Promise<void> {
  const line: LogLine = {
    id: crypto.randomUUID(),
    projectId,
    level,
    message,
    timestamp: new Date(),
  };

  // Store in-memory
  if (!inMemoryLogs.has(projectId)) {
    inMemoryLogs.set(projectId, []);
  }
  const buf = inMemoryLogs.get(projectId)!;
  buf.push(line);
  if (buf.length > MAX_IN_MEMORY_LINES) {
    buf.splice(0, buf.length - MAX_IN_MEMORY_LINES);
  }

  // Notify live subscribers
  listeners.get(projectId)?.forEach((fn) => {
    try { fn(line); } catch {}
  });

  // Persist to DB (async, don't await to avoid blocking process output)
  pool.query(
    `INSERT INTO logs (id, project_id, level, message, timestamp)
     VALUES ($1, $2, $3, $4, $5)`,
    [line.id, projectId, level, message, line.timestamp]
  ).catch((err) => logger.warn({ err }, "Failed to persist log line"));
}

export function getInMemoryLogs(projectId: string): LogLine[] {
  return inMemoryLogs.get(projectId) ?? [];
}

export async function getLogsFromDb(projectId: string, limit = 100): Promise<LogLine[]> {
  try {
    const result = await pool.query(
      `SELECT id, project_id, level, message, timestamp
       FROM logs
       WHERE project_id = $1
       ORDER BY timestamp DESC
       LIMIT $2`,
      [projectId, limit]
    );
    return result.rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      level: r.level as LogLine["level"],
      message: r.message,
      timestamp: r.timestamp,
    })).reverse();
  } catch (err) {
    logger.warn({ err }, "Failed to fetch logs from DB");
    return getInMemoryLogs(projectId).slice(-limit);
  }
}

export function clearInMemoryLogs(projectId: string): void {
  inMemoryLogs.delete(projectId);
}
