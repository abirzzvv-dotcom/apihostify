import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";
import { pool } from "../db/pool.js";
import { appendLog, clearInMemoryLogs } from "./logStore.js";
import { logger } from "../lib/logger.js";

export const PROJECTS_DIR = path.resolve(
  process.env["PROJECTS_DIR"] ?? "./projects-data"
);

// ─── Termux / Android memory constants ───────────────────────────────────────
// Optimize for low-RAM Android devices running Termux.
// Default Node heap limit: ~256MB.  Python is already lean.
const NODE_MAX_OLD_SPACE = parseInt(process.env["NODE_MAX_OLD_SPACE_MB"] ?? "128");
const SIGKILL_TIMEOUT_MS = 8000;   // shorter timeout on mobile

interface RunningProcess {
  pid: number;
  process: ChildProcess;
  startedAt: Date;
  deploymentId?: string;
  autoRestartCount: number;
}

const running = new Map<string, RunningProcess>();

export function getProjectDir(projectId: string): string {
  return path.join(PROJECTS_DIR, projectId);
}

export function isRunning(projectId: string): boolean {
  return running.has(projectId);
}

export async function ensureProjectDir(projectId: string): Promise<void> {
  const dir = getProjectDir(projectId);
  await fs.mkdir(dir, { recursive: true });
}

async function getProjectFromDb(projectId: string) {
  const result = await pool.query(
    `SELECT id, name, runtime, entry_point, status, memory_limit_mb, auto_restart
     FROM projects WHERE id = $1`,
    [projectId]
  );
  return result.rows[0] ?? null;
}

async function loadProjectEnv(projectId: string): Promise<Record<string, string>> {
  const envFile = path.join(getProjectDir(projectId), ".env");
  try {
    const content = await fs.readFile(envFile, "utf-8");
    const env: Record<string, string> = {};
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      // Handle quoted values: DATABASE_URL="postgres://..."
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) env[key] = val;
    }
    return env;
  } catch {
    return {};
  }
}

async function setProjectStatus(projectId: string, status: string): Promise<void> {
  await pool.query(
    `UPDATE projects SET status = $1, updated_at = NOW() WHERE id = $2`,
    [status, projectId]
  );
}

async function runInstall(
  projectId: string,
  projectDir: string,
  runtime: string,
  env: Record<string, string>
): Promise<void> {
  if (runtime === "nodejs") {
    try {
      await fs.access(path.join(projectDir, "package.json"));
    } catch {
      return; // no package.json, skip
    }

    await appendLog(projectId, "info", "[TermuxHost] Installing npm packages...");
    await setProjectStatus(projectId, "installing");

    await new Promise<void>((resolve, reject) => {
      // Use --prefer-offline and --no-audit to save bandwidth on mobile
      const install = spawn("npm", [
        "install",
        "--no-audit",
        "--no-fund",
        "--prefer-offline",
        "--legacy-peer-deps",
      ], { cwd: projectDir, env });

      install.stdout?.on("data", (d: Buffer) => appendLog(projectId, "stdout", d.toString().trim()));
      install.stderr?.on("data", (d: Buffer) => {
        const line = d.toString().trim();
        // npm progress noise is stderr — only log real errors
        if (line && !line.startsWith("npm notice") && !line.startsWith("npm warn")) {
          appendLog(projectId, "stderr", line);
        }
      });
      install.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`npm install failed: exit ${code}`))
      );
      install.on("error", reject);

      // 10-minute timeout for install on slow mobile connections
      setTimeout(() => { install.kill("SIGKILL"); reject(new Error("npm install timed out")); }, 10 * 60 * 1000);
    });

  } else if (runtime === "python") {
    try {
      await fs.access(path.join(projectDir, "requirements.txt"));
    } catch {
      return;
    }

    await appendLog(projectId, "info", "[TermuxHost] Installing pip packages...");
    await setProjectStatus(projectId, "installing");

    await new Promise<void>((resolve, reject) => {
      const install = spawn("pip3", [
        "install",
        "-r", "requirements.txt",
        "--quiet",
        "--disable-pip-version-check",
      ], { cwd: projectDir, env });

      install.stdout?.on("data", (d: Buffer) => appendLog(projectId, "stdout", d.toString().trim()));
      install.stderr?.on("data", (d: Buffer) => {
        const line = d.toString().trim();
        if (line) appendLog(projectId, "stderr", line);
      });
      install.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`pip install failed: exit ${code}`))
      );
      install.on("error", reject);

      setTimeout(() => { install.kill("SIGKILL"); reject(new Error("pip install timed out")); }, 10 * 60 * 1000);
    });
  }
}

export async function startProject(
  projectId: string,
  deploymentId?: string
): Promise<void> {
  if (running.has(projectId)) {
    throw new Error("Project is already running");
  }

  const project = await getProjectFromDb(projectId);
  if (!project) throw new Error("Project not found");

  const projectDir = getProjectDir(projectId);
  await fs.mkdir(projectDir, { recursive: true });

  // Build env: system env + project .env file
  const projectEnv = await loadProjectEnv(projectId);
  const env = {
    ...process.env,
    ...projectEnv,
    // Termux-friendly PATH additions
    PATH: `${projectDir}/node_modules/.bin:${process.env["PATH"] ?? "/usr/bin:/bin"}`,
  } as Record<string, string>;

  // Auto-install dependencies
  try {
    await runInstall(projectId, projectDir, project.runtime, env);
  } catch (err) {
    await appendLog(projectId, "warn", `[TermuxHost] Dependency install warning: ${String(err)}`);
    // Don't abort — project might still run without all deps
  }

  // Build the start command
  let cmd: string;
  let args: string[];
  const memMb = project.memory_limit_mb ?? 128;

  if (project.runtime === "nodejs") {
    cmd = "node";
    // Limit heap to help with Termux low-RAM environments
    args = [`--max-old-space-size=${Math.min(memMb, NODE_MAX_OLD_SPACE)}`, project.entry_point];
  } else if (project.runtime === "python") {
    cmd = "python3";
    args = ["-u", project.entry_point]; // -u for unbuffered output
  } else {
    throw new Error(`Unsupported runtime: ${project.runtime}`);
  }

  await appendLog(projectId, "info",
    `[TermuxHost] Starting ${project.name} (${project.runtime}) — heap limit: ${memMb}MB`
  );

  const proc = spawn(cmd, args, {
    cwd: projectDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  running.set(projectId, {
    pid: proc.pid ?? 0,
    process: proc,
    startedAt: new Date(),
    deploymentId,
    autoRestartCount: 0,
  });

  await setProjectStatus(projectId, "running");

  if (deploymentId) {
    await pool.query(
      "UPDATE deployments SET status = 'running' WHERE id = $1",
      [deploymentId]
    ).catch(() => {});
  }

  proc.stdout?.on("data", (data: Buffer) => {
    for (const line of data.toString().split("\n")) {
      if (line.trim()) appendLog(projectId, "stdout", line);
    }
  });

  proc.stderr?.on("data", (data: Buffer) => {
    for (const line of data.toString().split("\n")) {
      if (line.trim()) appendLog(projectId, "stderr", line);
    }
  });

  proc.on("error", (err) => {
    appendLog(projectId, "error", `[TermuxHost] Process error: ${err.message}`);
    running.delete(projectId);
    setProjectStatus(projectId, "error").catch(() => {});
    if (deploymentId) {
      pool.query(
        "UPDATE deployments SET status = 'failed', finished_at = NOW(), error_message = $1 WHERE id = $2",
        [err.message, deploymentId]
      ).catch(() => {});
    }
  });

  proc.on("close", async (code) => {
    const entry = running.get(projectId);
    running.delete(projectId);

    const msg = code === 0
      ? `[TermuxHost] Process exited with code 0`
      : `[TermuxHost] Process exited with code ${code}`;
    await appendLog(projectId, code === 0 ? "info" : "error", msg);

    if (deploymentId) {
      await pool.query(
        "UPDATE deployments SET status = $1, finished_at = NOW(), exit_code = $2 WHERE id = $3",
        [code === 0 ? "completed" : "failed", code, deploymentId]
      ).catch(() => {});
    }

    // Auto-restart logic (respects limit)
    const shouldAutoRestart = project.auto_restart && code !== 0 && (entry?.autoRestartCount ?? 0) < 5;
    if (shouldAutoRestart && entry) {
      const backoffMs = Math.min(1000 * Math.pow(2, entry.autoRestartCount), 30000);
      await appendLog(projectId, "warn",
        `[TermuxHost] Auto-restarting in ${backoffMs / 1000}s (attempt ${entry.autoRestartCount + 1}/5)...`
      );
      await setProjectStatus(projectId, "restarting").catch(() => {});
      setTimeout(async () => {
        try {
          await startProject(projectId);
          const newEntry = running.get(projectId);
          if (newEntry) newEntry.autoRestartCount = (entry?.autoRestartCount ?? 0) + 1;
        } catch (err) {
          appendLog(projectId, "error", `[TermuxHost] Auto-restart failed: ${String(err)}`).catch(() => {});
          setProjectStatus(projectId, "error").catch(() => {});
        }
      }, backoffMs);
    } else {
      await setProjectStatus(projectId, code === 0 ? "stopped" : "error").catch(() => {});
    }

    logger.info({ projectId, code }, "Project process closed");
  });

  logger.info({ projectId, pid: proc.pid, runtime: project.runtime }, "Project started");
}

export async function stopProject(projectId: string): Promise<void> {
  const entry = running.get(projectId);
  if (!entry) {
    await setProjectStatus(projectId, "stopped");
    return;
  }

  await appendLog(projectId, "info", "[TermuxHost] Stopping project...");

  entry.process.kill("SIGTERM");

  const killTimeout = setTimeout(() => {
    if (running.has(projectId)) {
      entry.process.kill("SIGKILL");
      appendLog(projectId, "warn", "[TermuxHost] Force-killed (SIGKILL)").catch(() => {});
    }
  }, SIGKILL_TIMEOUT_MS);

  await new Promise<void>((resolve) => {
    entry.process.on("close", () => {
      clearTimeout(killTimeout);
      resolve();
    });
    setTimeout(resolve, SIGKILL_TIMEOUT_MS + 2000);
  });

  running.delete(projectId);
  await setProjectStatus(projectId, "stopped");
  logger.info({ projectId }, "Project stopped");
}

export async function restartProject(projectId: string): Promise<void> {
  if (running.has(projectId)) {
    await stopProject(projectId);
  }
  clearInMemoryLogs(projectId);
  await startProject(projectId);
}

export function getProcessInfo(projectId: string) {
  const entry = running.get(projectId);
  if (!entry) return null;
  return {
    pid: entry.pid,
    startedAt: entry.startedAt,
    deploymentId: entry.deploymentId ?? null,
    autoRestartCount: entry.autoRestartCount,
  };
}

export function getAllRunning(): string[] {
  return Array.from(running.keys());
}

// Graceful shutdown
process.on("SIGTERM", async () => {
  logger.info("SIGTERM received, stopping all projects...");
  const ids = Array.from(running.keys());
  await Promise.allSettled(ids.map((id) => stopProject(id)));
});

process.on("SIGINT", async () => {
  const ids = Array.from(running.keys());
  await Promise.allSettled(ids.map((id) => stopProject(id)));
  process.exit(0);
});
