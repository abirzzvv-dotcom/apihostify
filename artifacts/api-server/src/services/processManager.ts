import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import fs from "node:fs/promises";
import { pool } from "../db/pool.js";
import { appendLog, clearInMemoryLogs } from "./logStore.js";
import { logger } from "../lib/logger.js";

export const PROJECTS_DIR = path.resolve(
  process.env["PROJECTS_DIR"] ?? "./projects-data"
);

interface RunningProcess {
  pid: number;
  process: ChildProcess;
  startedAt: Date;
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
    `SELECT id, name, runtime, entry_point, status FROM projects WHERE id = $1`,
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
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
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

export async function startProject(projectId: string): Promise<void> {
  if (running.has(projectId)) {
    throw new Error("Project is already running");
  }

  const project = await getProjectFromDb(projectId);
  if (!project) throw new Error("Project not found");

  const projectDir = getProjectDir(projectId);
  await fs.mkdir(projectDir, { recursive: true });

  const projectEnv = await loadProjectEnv(projectId);
  const env = { ...process.env, ...projectEnv } as Record<string, string>;

  let cmd: string;
  let args: string[];

  if (project.runtime === "nodejs") {
    cmd = "node";
    args = [project.entry_point];

    // Auto-install npm dependencies if package.json exists
    try {
      await fs.access(path.join(projectDir, "package.json"));
      await appendLog(projectId, "info", "[TermuxHost] Installing npm dependencies...");
      await setProjectStatus(projectId, "installing");
      await new Promise<void>((resolve, reject) => {
        const install = spawn("npm", ["install", "--no-audit", "--prefer-offline"], {
          cwd: projectDir,
          env,
        });
        install.stdout.on("data", (d: Buffer) => appendLog(projectId, "stdout", d.toString()));
        install.stderr.on("data", (d: Buffer) => appendLog(projectId, "stderr", d.toString()));
        install.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`npm install failed with code ${code}`))));
      });
    } catch (installErr) {
      if ((installErr as NodeJS.ErrnoException).code !== "ENOENT") {
        await appendLog(projectId, "warn", `[TermuxHost] npm install warning: ${String(installErr)}`);
      }
    }
  } else if (project.runtime === "python") {
    cmd = "python3";
    args = [project.entry_point];

    // Auto-install pip dependencies if requirements.txt exists
    try {
      await fs.access(path.join(projectDir, "requirements.txt"));
      await appendLog(projectId, "info", "[TermuxHost] Installing pip dependencies...");
      await setProjectStatus(projectId, "installing");
      await new Promise<void>((resolve, reject) => {
        const install = spawn("pip3", ["install", "-r", "requirements.txt"], {
          cwd: projectDir,
          env,
        });
        install.stdout.on("data", (d: Buffer) => appendLog(projectId, "stdout", d.toString()));
        install.stderr.on("data", (d: Buffer) => appendLog(projectId, "stderr", d.toString()));
        install.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`pip install failed with code ${code}`))));
      });
    } catch (installErr) {
      if ((installErr as NodeJS.ErrnoException).code !== "ENOENT") {
        await appendLog(projectId, "warn", `[TermuxHost] pip install warning: ${String(installErr)}`);
      }
    }
  } else {
    throw new Error(`Unsupported runtime: ${project.runtime}`);
  }

  await appendLog(projectId, "info", `[TermuxHost] Starting ${project.name} (${project.runtime})...`);

  const proc = spawn(cmd, args, {
    cwd: projectDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  running.set(projectId, {
    pid: proc.pid ?? 0,
    process: proc,
    startedAt: new Date(),
  });

  await setProjectStatus(projectId, "running");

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
  });

  proc.on("close", (code) => {
    running.delete(projectId);
    const msg = code === 0
      ? `[TermuxHost] Process exited with code 0`
      : `[TermuxHost] Process exited with code ${code}`;
    appendLog(projectId, code === 0 ? "info" : "error", msg);
    setProjectStatus(projectId, code === 0 ? "stopped" : "error").catch(() => {});
  });

  logger.info({ projectId, pid: proc.pid }, "Project started");
}

export async function stopProject(projectId: string): Promise<void> {
  const entry = running.get(projectId);
  if (!entry) {
    // Update DB status anyway
    await setProjectStatus(projectId, "stopped");
    return;
  }

  await appendLog(projectId, "info", "[TermuxHost] Stopping project...");

  entry.process.kill("SIGTERM");

  // Force kill after 10 seconds
  const timeout = setTimeout(() => {
    if (running.has(projectId)) {
      entry.process.kill("SIGKILL");
    }
  }, 10000);

  await new Promise<void>((resolve) => {
    entry.process.on("close", () => {
      clearTimeout(timeout);
      resolve();
    });
    // Resolve anyway after 12s
    setTimeout(resolve, 12000);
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
  };
}

// On shutdown, stop all processes
process.on("SIGTERM", async () => {
  for (const [id] of running) {
    await stopProject(id).catch(() => {});
  }
});
