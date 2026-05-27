import os from "node:os";
import { pool } from "../db/pool.js";

export interface SystemStats {
  cpu: number;
  memoryUsed: number;
  memoryTotal: number;
  memoryPercent: number;
  uptime: number;
  projectCount: number;
  runningCount: number;
}

// Simple CPU usage measurement
let lastCpuUsage = process.cpuUsage();
let lastCpuTime = Date.now();

export function measureCpu(): number {
  const now = Date.now();
  const elapsed = now - lastCpuTime;
  if (elapsed < 100) return 0;

  const usage = process.cpuUsage(lastCpuUsage);
  const totalMs = (usage.user + usage.system) / 1000;
  const cpuPercent = Math.min(100, (totalMs / elapsed) * 100);

  lastCpuUsage = process.cpuUsage();
  lastCpuTime = now;

  return Math.round(cpuPercent * 10) / 10;
}

export async function getSystemStats(userId?: string): Promise<SystemStats> {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  let projectCount = 0;
  let runningCount = 0;

  try {
    const params: string[] = [];
    let query = "SELECT COUNT(*) as total, SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) as running FROM projects";
    if (userId) {
      query += " WHERE user_id = $1";
      params.push(userId);
    }
    const result = await pool.query(query, params);
    projectCount = parseInt(result.rows[0].total) || 0;
    runningCount = parseInt(result.rows[0].running) || 0;
  } catch {
    // ignore DB errors
  }

  return {
    cpu: measureCpu(),
    memoryUsed: usedMem,
    memoryTotal: totalMem,
    memoryPercent: Math.round((usedMem / totalMem) * 1000) / 10,
    uptime: os.uptime(),
    projectCount,
    runningCount,
  };
}
