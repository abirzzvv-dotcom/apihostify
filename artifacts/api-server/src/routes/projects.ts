import { Router } from "express";
import path from "node:path";
import fs from "node:fs/promises";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  startProject,
  stopProject,
  restartProject,
  getProjectDir,
  getProcessInfo,
} from "../services/processManager.js";
import { getLogsFromDb } from "../services/logStore.js";

const router = Router();

function mapProject(r: Record<string, unknown>) {
  return {
    id: r["id"],
    userId: r["user_id"],
    name: r["name"],
    description: r["description"] ?? null,
    runtime: r["runtime"],
    entryPoint: r["entry_point"],
    status: r["status"],
    port: r["port"] ?? null,
    memoryLimitMb: r["memory_limit_mb"] ?? 128,
    cpuLimitPercent: r["cpu_limit_percent"] ?? 80,
    autoRestart: r["auto_restart"] ?? false,
    createdAt: r["created_at"],
    updatedAt: r["updated_at"],
  };
}

// ─── GET /projects ────────────────────────────────────────────────────────────
router.get("/projects", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, user_id, name, description, runtime, entry_point, status, port,
              memory_limit_mb, cpu_limit_percent, auto_restart, created_at, updated_at
       FROM projects WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    return void res.json(result.rows.map(mapProject));
  } catch (err) {
    req.log.error({ err }, "Get projects failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /projects ───────────────────────────────────────────────────────────
router.post("/projects", requireAuth, async (req, res) => {
  try {
    const {
      name,
      description,
      runtime,
      entryPoint,
      memoryLimitMb = 128,
      autoRestart = false,
    } = req.body as Record<string, unknown>;

    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return void res.status(400).json({ error: "Project name is required" });
    }
    if (!runtime || !["nodejs", "python"].includes(String(runtime))) {
      return void res.status(400).json({ error: "Runtime must be nodejs or python" });
    }
    const ep = entryPoint || (runtime === "nodejs" ? "index.js" : "main.py");

    const result = await pool.query(
      `INSERT INTO projects (user_id, name, description, runtime, entry_point, memory_limit_mb, auto_restart)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, user_id, name, description, runtime, entry_point, status, port,
                 memory_limit_mb, cpu_limit_percent, auto_restart, created_at, updated_at`,
      [
        req.user!.id,
        name.trim(),
        description ?? null,
        runtime,
        ep,
        Math.min(Number(memoryLimitMb) || 128, 512),
        Boolean(autoRestart),
      ]
    );
    const project = result.rows[0];

    // Create project directory + default entry file
    const dir = getProjectDir(project.id);
    await fs.mkdir(dir, { recursive: true });

    const entryPath = path.join(dir, project.entry_point);
    try {
      await fs.access(entryPath);
    } catch {
      const defaultContent = project.runtime === "nodejs"
        ? `// ${project.name}\n// TermuxHost Project\n// External services: use .env for DATABASE_URL, MONGO_URI, DISCORD_TOKEN, etc.\n\nconsole.log("${project.name} started");\n\n// Example: Express server\n// const express = require('express');\n// const app = express();\n// const PORT = process.env.PORT || 3000;\n// app.get('/', (req, res) => res.send('Hello from TermuxHost!'));\n// app.listen(PORT, () => console.log(\`Server on port \${PORT}\`));\n`
        : `# ${project.name}\n# TermuxHost Project\n# External services: use .env for DATABASE_URL, MONGO_URI, DISCORD_TOKEN, etc.\n\nprint("${project.name} started")\n\n# Example: Flask server\n# from flask import Flask\n# app = Flask(__name__)\n# @app.route('/')\n# def hello(): return 'Hello from TermuxHost!'\n# if __name__ == '__main__': app.run()\n`;
      await fs.mkdir(path.dirname(entryPath), { recursive: true });
      await fs.writeFile(entryPath, defaultContent, "utf-8");
    }

    // Create default .env file with examples
    const envPath = path.join(dir, ".env");
    try {
      await fs.access(envPath);
    } catch {
      const envContent = `# Environment Variables for ${project.name}\n# These are loaded automatically when your project starts.\n#\n# Examples of external service connections:\n# DATABASE_URL=postgresql://user:pass@neon.tech/dbname\n# MONGO_URI=mongodb+srv://user:pass@cluster.mongodb.net/dbname\n# REDIS_URL=redis://default:pass@redis-cloud.com:12345\n# SUPABASE_URL=https://xxx.supabase.co\n# SUPABASE_ANON_KEY=your-key\n# FIREBASE_PROJECT_ID=your-project\n# DISCORD_TOKEN=your-bot-token\n# API_KEY=your-api-key\n# PORT=3000\n`;
      await fs.writeFile(envPath, envContent, "utf-8");
    }

    return void res.status(201).json(mapProject(project));
  } catch (err) {
    req.log.error({ err }, "Create project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── GET /projects/:id ────────────────────────────────────────────────────────
router.get("/projects/:id", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    const result = await pool.query(
      `SELECT id, user_id, name, description, runtime, entry_point, status, port,
              memory_limit_mb, cpu_limit_percent, auto_restart, created_at, updated_at
       FROM projects WHERE id = $1 AND user_id = $2`,
      [id, req.user!.id]
    );
    if (!result.rows.length) return void res.status(404).json({ error: "Project not found" });

    const project = mapProject(result.rows[0]);
    const processInfo = getProcessInfo(id);
    return void res.json({ ...project, processInfo });
  } catch (err) {
    req.log.error({ err }, "Get project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── PATCH /projects/:id ──────────────────────────────────────────────────────
router.patch("/projects/:id", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    const { name, description, entryPoint, memoryLimitMb, autoRestart } = req.body as Record<string, unknown>;

    const check = await pool.query(
      "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
      [id, req.user!.id]
    );
    if (!check.rows.length) return void res.status(404).json({ error: "Project not found" });

    const updates: string[] = ["updated_at = NOW()"];
    const values: unknown[] = [];
    let paramIdx = 1;

    if (name !== undefined) { updates.push(`name = $${paramIdx++}`); values.push(String(name).trim()); }
    if (description !== undefined) { updates.push(`description = $${paramIdx++}`); values.push(description ?? null); }
    if (entryPoint !== undefined) { updates.push(`entry_point = $${paramIdx++}`); values.push(String(entryPoint)); }
    if (memoryLimitMb !== undefined) { updates.push(`memory_limit_mb = $${paramIdx++}`); values.push(Math.min(Number(memoryLimitMb) || 128, 512)); }
    if (autoRestart !== undefined) { updates.push(`auto_restart = $${paramIdx++}`); values.push(Boolean(autoRestart)); }

    values.push(id);
    const result = await pool.query(
      `UPDATE projects SET ${updates.join(", ")} WHERE id = $${paramIdx}
       RETURNING id, user_id, name, description, runtime, entry_point, status, port,
                 memory_limit_mb, cpu_limit_percent, auto_restart, created_at, updated_at`,
      values
    );

    return void res.json(mapProject(result.rows[0]));
  } catch (err) {
    req.log.error({ err }, "Update project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── DELETE /projects/:id ─────────────────────────────────────────────────────
router.delete("/projects/:id", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    try { await stopProject(id); } catch {}
    await pool.query("DELETE FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id]);
    return void res.json({ success: true, message: "Project deleted" });
  } catch (err) {
    req.log.error({ err }, "Delete project failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── Lifecycle ────────────────────────────────────────────────────────────────
async function ownerCheck(id: string, userId: string, res: ReturnType<typeof import("express")["response"]["json"]>) {
  const check = await pool.query(
    "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
    [id, userId]
  );
  return check.rows.length > 0;
}

router.post("/projects/:id/start", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    if (!(await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id])).rows.length) {
      return void res.status(404).json({ error: "Project not found" });
    }
    await startProject(id);
    return void res.json({ success: true, message: "Project started" });
  } catch (err) {
    return void res.status(400).json({ error: String(err) });
  }
});

router.post("/projects/:id/stop", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    if (!(await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id])).rows.length) {
      return void res.status(404).json({ error: "Project not found" });
    }
    await stopProject(id);
    return void res.json({ success: true, message: "Project stopped" });
  } catch (err) {
    return void res.status(500).json({ error: String(err) });
  }
});

router.post("/projects/:id/restart", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    if (!(await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id])).rows.length) {
      return void res.status(404).json({ error: "Project not found" });
    }
    await restartProject(id);
    return void res.json({ success: true, message: "Project restarted" });
  } catch (err) {
    return void res.status(500).json({ error: String(err) });
  }
});

// ─── GET /projects/:id/logs ───────────────────────────────────────────────────
router.get("/projects/:id/logs", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    const limit = Math.min(parseInt(String(req.query["limit"] ?? "100")), 500);

    if (!(await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id])).rows.length) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const logs = await getLogsFromDb(id, limit);
    return void res.json(logs);
  } catch (err) {
    req.log.error({ err }, "Get logs failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── GET /projects/:id/env ────────────────────────────────────────────────────
router.get("/projects/:id/env", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    if (!(await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id])).rows.length) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const envFile = path.join(getProjectDir(id), ".env");
    try {
      const content = await fs.readFile(envFile, "utf-8");
      const env: Record<string, string> = {};
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const idx = trimmed.indexOf("=");
        if (idx === -1) continue;
        const key = trimmed.slice(0, idx).trim();
        let val = trimmed.slice(idx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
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

// ─── POST /projects/:id/env ───────────────────────────────────────────────────
router.post("/projects/:id/env", requireAuth, async (req, res) => {
  try {
    const id = String(req.params["id"]);
    if (!(await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [id, req.user!.id])).rows.length) {
      return void res.status(404).json({ error: "Project not found" });
    }

    if (typeof req.body !== "object" || req.body === null) {
      return void res.status(400).json({ error: "Invalid env object" });
    }

    const envLines: string[] = [];
    for (const [k, v] of Object.entries(req.body as Record<string, string>)) {
      if (typeof k === "string" && k.trim()) {
        // Write value as-is; quote if it contains spaces or special chars
        const val = String(v ?? "");
        const needsQuoting = /[\s"'\\;#]/.test(val);
        envLines.push(`${k.trim()}=${needsQuoting ? `"${val.replace(/"/g, '\\"')}"` : val}`);
      }
    }

    const envFile = path.join(getProjectDir(id), ".env");
    await fs.writeFile(
      envFile,
      `# Environment Variables\n# Loaded automatically when your project starts.\n\n${envLines.join("\n")}\n`,
      "utf-8"
    );

    return void res.json({ success: true, message: "Environment variables saved" });
  } catch (err) {
    req.log.error({ err }, "Set env failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
