import { Router } from "express";
import os from "node:os";
import { requireAuth } from "../middleware/authMiddleware.js";
import { getSystemStats } from "../services/systemStats.js";
import { getAllRunning } from "../services/processManager.js";
import { pool } from "../db/pool.js";

const router = Router();

// GET /stats
router.get("/stats", requireAuth, async (req, res) => {
  try {
    const stats = await getSystemStats(req.user!.id);

    // Add Termux/Android specific info
    const isTermux = Boolean(
      process.env["PREFIX"]?.includes("termux") ||
      process.env["TERMUX_VERSION"] ||
      process.env["ANDROID_DATA"]
    );

    return void res.json({
      ...stats,
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      isTermux,
      loadAverage: os.loadavg(),
      runningProjects: getAllRunning(),
    });
  } catch (err) {
    req.log.error({ err }, "Get stats failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// GET /stats/projects — per-project resource summary
router.get("/stats/projects", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, status, runtime, memory_limit_mb, auto_restart
       FROM projects WHERE user_id = $1`,
      [req.user!.id]
    );

    const running = getAllRunning();
    const projects = result.rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      runtime: r.runtime,
      memoryLimitMb: r.memory_limit_mb,
      autoRestart: r.auto_restart,
      isRunning: running.includes(r.id),
    }));

    return void res.json(projects);
  } catch (err) {
    req.log.error({ err }, "Get project stats failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
