import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  startProject,
  stopProject,
  restartProject,
} from "../services/processManager.js";
import { getLogsFromDb } from "../services/logStore.js";
import {
  CreateProjectBody,
  GetProjectParams,
  DeleteProjectParams,
  StartProjectParams,
  StopProjectParams,
  RestartProjectParams,
  GetProjectLogsParams,
  GetProjectLogsQueryParams,
  GetProjectEnvParams,
  SetProjectEnvParams,
} from "@workspace/api-zod";
import fs from "node:fs/promises";
import path from "node:path";
import { getProjectDir } from "../services/processManager.js";

const router = Router();

// GET /projects
router.get("/projects", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, user_id, name, description, runtime, entry_point, status, port, created_at, updated_at
       FROM projects WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    return void res.json(
      result.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        description: r.description ?? undefined,
        runtime: r.runtime,
        entryPoint: r.entry_point,
        status: r.status,
        port: r.port ?? null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }))
    );
  } catch (err) {
    req.log.error({ err }, "Get projects failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /projects
router.post("/projects", requireAuth, async (req, res) => {
  try {
    const parsed = CreateProjectBody.safeParse(req.body);
    if (!parsed.success) {
      return void res.status(400).json({ error: "Invalid request body" });
    }
    const { name, description, runtime, entryPoint } = parsed.data;

    if (!["nodejs", "python"].includes(runtime)) {
      return void res.status(400).json({ error: "Runtime must be nodejs or python" });
    }

    const result = await pool.query(
      `INSERT INTO projects (user_id, name, description, runtime, entry_point)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, name, description, runtime, entry_point, status, port, created_at, updated_at`,
      [req.user!.id, name, description ?? null, runtime, entryPoint]
    );
    const project = result.rows[0];

    // Create project directory
    const dir = getProjectDir(project.id);
    await fs.mkdir(dir, { recursive: true });

    // Create default entry file if it doesn't exist
    const entryPath = path.join(dir, project.entry_point);
    try {
      await fs.access(entryPath);
    } catch {
      const defaultContent = project.runtime === "nodejs"
        ? `// ${project.name}\nconsole.log("${project.name} started");\n`
        : `# ${project.name}\nprint("${project.name} started")\n`;
      await fs.mkdir(path.dirname(entryPath), { recursive: true });
      await fs.writeFile(entryPath, defaultContent, "utf-8");
    }

    return void res.status(201).json({
      id: project.id,
      userId: project.user_id,
      name: project.name,
      description: project.description ?? undefined,
      runtime: project.runtime,
      entryPoint: project.entry_point,
      status: project.status,
      port: project.port ?? null,
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    });
  } catch (err) {
    req.log.error({ err }, "Create project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// GET /projects/:id
router.get("/projects/:id", requireAuth, async (req, res) => {
  try {
    const parsed = GetProjectParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    const result = await pool.query(
      `SELECT id, user_id, name, description, runtime, entry_point, status, port, created_at, updated_at
       FROM projects WHERE id = $1 AND user_id = $2`,
      [parsed.data.id, req.user!.id]
    );
    if (!result.rows.length) return void res.status(404).json({ error: "Project not found" });

    const r = result.rows[0];
    return void res.json({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      description: r.description ?? undefined,
      runtime: r.runtime,
      entryPoint: r.entry_point,
      status: r.status,
      port: r.port ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  } catch (err) {
    req.log.error({ err }, "Get project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// DELETE /projects/:id
router.delete("/projects/:id", requireAuth, async (req, res) => {
  try {
    const parsed = DeleteProjectParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    // Stop if running
    try { await stopProject(parsed.data.id); } catch {}

    await pool.query(
      "DELETE FROM projects WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );

    // Optionally remove project dir (soft delete - leave files)
    return void res.json({ success: true, message: "Project deleted" });
  } catch (err) {
    req.log.error({ err }, "Delete project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /projects/:id/start
router.post("/projects/:id/start", requireAuth, async (req, res) => {
  try {
    const parsed = StartProjectParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    // Verify ownership
    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    await startProject(parsed.data.id);
    return void res.json({ success: true, message: "Project started" });
  } catch (err) {
    req.log.error({ err }, "Start project failed");
    return void res.status(500).json({ error: String(err) });
  }
});

// POST /projects/:id/stop
router.post("/projects/:id/stop", requireAuth, async (req, res) => {
  try {
    const parsed = StopProjectParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    await stopProject(parsed.data.id);
    return void res.json({ success: true, message: "Project stopped" });
  } catch (err) {
    req.log.error({ err }, "Stop project failed");
    return void res.status(500).json({ error: String(err) });
  }
});

// POST /projects/:id/restart
router.post("/projects/:id/restart", requireAuth, async (req, res) => {
  try {
    const parsed = RestartProjectParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    await restartProject(parsed.data.id);
    return void res.json({ success: true, message: "Project restarted" });
  } catch (err) {
    req.log.error({ err }, "Restart project failed");
    return void res.status(500).json({ error: String(err) });
  }
});

// GET /projects/:id/logs
router.get("/projects/:id/logs", requireAuth, async (req, res) => {
  try {
    const paramsParsed = GetProjectLogsParams.safeParse(req.params);
    if (!paramsParsed.success) return void res.status(400).json({ error: "Invalid params" });

    const queryParsed = GetProjectLogsQueryParams.safeParse(req.query);
    const limit = queryParsed.success ? queryParsed.data.limit : 100;

    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [paramsParsed.data.id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    const logs = await getLogsFromDb(paramsParsed.data.id, limit);
    return void res.json(logs);
  } catch (err) {
    req.log.error({ err }, "Get logs failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// GET /projects/:id/env
router.get("/projects/:id/env", requireAuth, async (req, res) => {
  try {
    const parsed = GetProjectEnvParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    const envFile = path.join(getProjectDir(parsed.data.id), ".env");
    try {
      const content = await fs.readFile(envFile, "utf-8");
      const env: Record<string, string> = {};
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const idx = trimmed.indexOf("=");
        if (idx === -1) continue;
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
        if (key) env[key] = val;
      }
      return void res.json(env);
    } catch {
      return void res.json({});
    }
  } catch (err) {
    req.log.error({ err }, "Get env failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /projects/:id/env
router.post("/projects/:id/env", requireAuth, async (req, res) => {
  try {
    const parsed = SetProjectEnvParams.safeParse(req.params);
    if (!parsed.success) return void res.status(400).json({ error: "Invalid params" });

    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    if (typeof req.body !== "object" || req.body === null) {
      return void res.status(400).json({ error: "Invalid env object" });
    }

    const envLines = Object.entries(req.body as Record<string, string>)
      .filter(([k, v]) => typeof k === "string" && typeof v === "string" && /^[A-Z_][A-Z0-9_]*$/i.test(k))
      .map(([k, v]) => `${k}=${v}`);

    const envFile = path.join(getProjectDir(parsed.data.id), ".env");
    await fs.writeFile(envFile, envLines.join("\n") + "\n", "utf-8");

    return void res.json({ success: true, message: "Environment variables saved" });
  } catch (err) {
    req.log.error({ err }, "Set env failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
