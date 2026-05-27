import { Router } from "express";
import { spawn } from "node:child_process";
import path from "node:path";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { getProjectDir } from "../services/processManager.js";
import { appendLog } from "../services/logStore.js";

const router = Router();

// ─── Allowlist ────────────────────────────────────────────────────────────────
const ALLOWED_COMMANDS = new Set([
  "ls", "pwd", "cat", "echo", "node", "npm", "npx",
  "python", "python3", "pip", "pip3",
  "mkdir", "touch", "cp", "mv", "rm",
  "grep", "find", "head", "tail", "wc",
  "git", "curl", "wget",
  "ps", "kill", "pkill",
  "env", "printenv", "which", "type",
  "chmod", "tar", "unzip", "zip",
  "jq", "sed", "awk", "cut", "sort", "uniq",
  "df", "du", "free", "date", "whoami", "hostname",
]);

const BLOCKED_PATTERNS = [
  /\bsudo\b/, /\bpasswd\b/, /\badduser\b/, /\buseradd\b/,
  /\/etc\/shadow/, /\/etc\/passwd/,
  /\brm\s+-rf\s+\/\b/, />\s*\/dev\//, /\bdd\b.*of=\/dev/,
  /\bfdisk\b/, /\bmkfs\b/, /\biptables\b/,
  /\bnc\b.*-e\b/, /\bbash\s+-i\b/,
];

function isSafeCommand(cmd: string): { safe: boolean; reason?: string } {
  const trimmed = cmd.trim();
  if (!trimmed) return { safe: false, reason: "Empty command" };
  for (const p of BLOCKED_PATTERNS) {
    if (p.test(trimmed)) return { safe: false, reason: "Command contains restricted patterns" };
  }
  const baseCmd = path.basename(trimmed.split(/\s+/)[0]!);
  if (!ALLOWED_COMMANDS.has(baseCmd)) {
    return { safe: false, reason: `Command '${baseCmd}' is not in the allowlist` };
  }
  return { safe: true };
}

async function verifyAccess(projectId: string, userId: string): Promise<boolean> {
  const r = await pool.query("SELECT id FROM projects WHERE id = $1 AND user_id = $2", [projectId, userId]);
  return r.rows.length > 0;
}

// ─── POST /projects/:id/terminal/exec ────────────────────────────────────────
router.post("/projects/:id/terminal/exec", requireAuth, async (req, res) => {
  try {
    const projectId = String(req.params["id"]);
    const { command, timeout: timeoutMs = 10000 } = req.body as { command?: string; timeout?: number };

    if (!command) return void res.status(400).json({ error: "command is required" });

    const safeCheck = isSafeCommand(command);
    if (!safeCheck.safe) return void res.status(403).json({ error: safeCheck.reason });

    if (!(await verifyAccess(projectId, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const projectDir = getProjectDir(projectId);
    const cappedTimeout = Math.min(Number(timeoutMs) || 10000, 60000);
    const output: string[] = [];
    const errors: string[] = [];

    await new Promise<void>((resolve) => {
      const proc = spawn("sh", ["-c", command], {
        cwd: projectDir,
        env: { ...process.env, HOME: projectDir, TERM: "xterm-256color" } as Record<string, string>,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const timer = setTimeout(() => {
        proc.kill("SIGKILL");
        errors.push("\n[TermuxHost] Command timed out");
        resolve();
      }, cappedTimeout);

      proc.stdout?.on("data", (d: Buffer) => output.push(d.toString()));
      proc.stderr?.on("data", (d: Buffer) => errors.push(d.toString()));

      proc.on("close", () => {
        clearTimeout(timer);
        appendLog(projectId, "info", `[terminal] $ ${command}`).catch(() => {});
        if (output.length) appendLog(projectId, "stdout", output.join("")).catch(() => {});
        if (errors.length) appendLog(projectId, "stderr", errors.join("")).catch(() => {});
        resolve();
      });

      proc.on("error", (err) => {
        clearTimeout(timer);
        errors.push(`\nError: ${err.message}`);
        resolve();
      });
    });

    return void res.json({ output: output.join(""), stderr: errors.join(""), command });
  } catch (err) {
    req.log.error({ err }, "Terminal exec failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /projects/:id/terminal/install ─────────────────────────────────────
router.post("/projects/:id/terminal/install", requireAuth, async (req, res) => {
  try {
    const projectId = String(req.params["id"]);
    const { packages, runtime } = req.body as { packages?: string[]; runtime?: string };

    if (!packages || !Array.isArray(packages) || packages.length === 0) {
      return void res.status(400).json({ error: "packages array is required" });
    }
    if (!runtime || !["nodejs", "python"].includes(runtime)) {
      return void res.status(400).json({ error: "runtime must be nodejs or python" });
    }
    if (!(await verifyAccess(projectId, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const validPkg = /^[@a-zA-Z0-9][a-zA-Z0-9._/-]*(@[a-zA-Z0-9._-]+)?$/;
    const invalid = packages.filter((p) => !validPkg.test(p));
    if (invalid.length) return void res.status(400).json({ error: `Invalid package names: ${invalid.join(", ")}` });

    const projectDir = getProjectDir(projectId);
    await appendLog(projectId, "info", `[TermuxHost] Installing: ${packages.join(", ")}`);

    const cmd = runtime === "nodejs"
      ? ["npm", "install", "--no-audit", "--no-fund", "--prefer-offline", ...packages]
      : ["pip3", "install", "--quiet", "--disable-pip-version-check", ...packages];

    const output: string[] = [];

    await new Promise<void>((resolve) => {
      const proc = spawn(cmd[0]!, cmd.slice(1), {
        cwd: projectDir,
        env: { ...process.env } as Record<string, string>,
        stdio: ["ignore", "pipe", "pipe"],
      });

      proc.stdout?.on("data", (d: Buffer) => {
        const line = d.toString();
        output.push(line);
        appendLog(projectId, "stdout", line.trim()).catch(() => {});
      });
      proc.stderr?.on("data", (d: Buffer) => {
        const line = d.toString();
        output.push(line);
        if (line.trim() && !line.startsWith("npm notice") && !line.startsWith("npm warn")) {
          appendLog(projectId, "stderr", line.trim()).catch(() => {});
        }
      });
      proc.on("close", (code) => {
        appendLog(projectId, code === 0 ? "info" : "error",
          code === 0 ? "[TermuxHost] Installation complete" : `[TermuxHost] Install failed (exit ${code})`
        ).catch(() => {});
        resolve();
      });
      proc.on("error", (err) => {
        appendLog(projectId, "error", `[TermuxHost] Install error: ${err.message}`).catch(() => {});
        resolve();
      });
      setTimeout(() => { proc.kill("SIGKILL"); resolve(); }, 5 * 60 * 1000);
    });

    return void res.json({ success: true, output: output.join(""), message: `Installed: ${packages.join(", ")}` });
  } catch (err) {
    req.log.error({ err }, "Package install failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
