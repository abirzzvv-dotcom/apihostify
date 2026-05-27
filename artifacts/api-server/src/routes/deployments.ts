import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { startProject, stopProject } from "../services/processManager.js";
import { appendLog, clearInMemoryLogs } from "../services/logStore.js";
import { logger } from "../lib/logger.js";

const router = Router();

async function verifyProjectAccess(projectId: string, userId: string) {
  const result = await pool.query(
    "SELECT id, name, runtime, entry_point, status FROM projects WHERE id = $1 AND user_id = $2",
    [projectId, userId]
  );
  return result.rows[0] ?? null;
}

// ─── GET /projects/:id/deployments ───────────────────────────────────────────
router.get("/projects/:id/deployments", requireAuth, async (req, res) => {
  try {
    const projectId = String(req.params["id"]);

    if (!(await verifyProjectAccess(projectId, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const limit = Math.min(parseInt(String(req.query["limit"] ?? "20")), 100);

    const result = await pool.query(
      `SELECT id, project_id, user_id, trigger, status,
              started_at, finished_at, exit_code, error_message,
              runtime, entry_point
       FROM deployments
       WHERE project_id = $1
       ORDER BY started_at DESC
       LIMIT $2`,
      [projectId, limit]
    );

    return void res.json(
      result.rows.map((r) => ({
        id: r.id,
        projectId: r.project_id,
        userId: r.user_id,
        trigger: r.trigger,
        status: r.status,
        startedAt: r.started_at,
        finishedAt: r.finished_at ?? null,
        exitCode: r.exit_code ?? null,
        errorMessage: r.error_message ?? null,
        runtime: r.runtime,
        entryPoint: r.entry_point,
      }))
    );
  } catch (err) {
    req.log.error({ err }, "Get deployments failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── GET /projects/:id/deployments/:deployId ──────────────────────────────────
router.get("/projects/:id/deployments/:deployId", requireAuth, async (req, res) => {
  try {
    const projectId = String(req.params["id"]);
    const deployId = String(req.params["deployId"]);

    if (!(await verifyProjectAccess(projectId, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const result = await pool.query(
      `SELECT d.*,
              (SELECT json_agg(l ORDER BY l.timestamp ASC)
               FROM logs l WHERE l.deployment_id = d.id) as deploy_logs
       FROM deployments d
       WHERE d.id = $1 AND d.project_id = $2`,
      [deployId, projectId]
    );

    if (!result.rows.length) return void res.status(404).json({ error: "Deployment not found" });

    const r = result.rows[0];
    return void res.json({
      id: r.id,
      projectId: r.project_id,
      trigger: r.trigger,
      status: r.status,
      startedAt: r.started_at,
      finishedAt: r.finished_at ?? null,
      exitCode: r.exit_code ?? null,
      errorMessage: r.error_message ?? null,
      runtime: r.runtime,
      entryPoint: r.entry_point,
      logs: r.deploy_logs ?? [],
    });
  } catch (err) {
    req.log.error({ err }, "Get deployment failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /projects/:id/deploy ────────────────────────────────────────────────
router.post("/projects/:id/deploy", requireAuth, async (req, res) => {
  const projectId = String(req.params["id"]);

  try {
    const project = await verifyProjectAccess(projectId, req.user!.id);
    if (!project) return void res.status(404).json({ error: "Project not found" });

    // Stop any existing process
    try { await stopProject(projectId); } catch {}

    // Create deployment record
    const deployResult = await pool.query(
      `INSERT INTO deployments (project_id, user_id, trigger, status, runtime, entry_point)
       VALUES ($1, $2, $3, 'deploying', $4, $5)
       RETURNING id`,
      [
        projectId,
        req.user!.id,
        String((req.body as { trigger?: string })?.trigger ?? "manual"),
        String(project.runtime),
        String(project.entry_point),
      ]
    );
    const deploymentId = String(deployResult.rows[0].id);

    clearInMemoryLogs(projectId);
    await appendLog(projectId, "info", `[TermuxHost] Deployment ${deploymentId.slice(0, 8)} started`);

    // Respond immediately, then start in background
    res.json({ success: true, deploymentId, message: "Deployment started" });

    startProject(projectId, deploymentId)
      .then(async () => {
        await pool.query(
          "UPDATE deployments SET status = 'running', finished_at = NOW() WHERE id = $1",
          [deploymentId]
        );
        logger.info({ deploymentId, projectId }, "Deployment running");
      })
      .catch(async (err: Error) => {
        await pool.query(
          "UPDATE deployments SET status = 'failed', finished_at = NOW(), error_message = $1 WHERE id = $2",
          [err.message, deploymentId]
        );
        await appendLog(projectId, "error", `[TermuxHost] Deployment failed: ${err.message}`);
        logger.error({ err, deploymentId }, "Deployment failed");
      });
  } catch (err) {
    req.log.error({ err }, "Deploy failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
