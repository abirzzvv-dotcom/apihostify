import { Router } from "express";
import path from "node:path";
import fs from "node:fs/promises";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { getProjectDir } from "../services/processManager.js";
import {
  ListProjectFilesParams,
  ListProjectFilesQueryParams,
  UploadProjectFileParams,
  UploadProjectFileBody,
  ReadProjectFileParams,
  ReadProjectFileQueryParams,
  WriteProjectFileParams,
  WriteProjectFileBody,
} from "@workspace/api-zod";

const router = Router();

// Prevent path traversal: ensure resolved path is within project dir
function safePath(projectId: string, filePath: string): string | null {
  const baseDir = getProjectDir(projectId);
  const normalized = path.normalize(filePath).replace(/^(\.\.(\/|\\|$))+/, "");
  const resolved = path.resolve(baseDir, normalized.startsWith("/") ? normalized.slice(1) : normalized);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    return null;
  }
  return resolved;
}

async function verifyProjectOwnership(projectId: string, userId: string): Promise<boolean> {
  const result = await pool.query(
    "SELECT id FROM projects WHERE id = $1 AND user_id = $2",
    [projectId, userId]
  );
  return result.rows.length > 0;
}

// GET /projects/:id/files
router.get("/projects/:id/files", requireAuth, async (req, res) => {
  try {
    const paramsParsed = ListProjectFilesParams.safeParse(req.params);
    if (!paramsParsed.success) return void res.status(400).json({ error: "Invalid params" });

    const queryParsed = ListProjectFilesQueryParams.safeParse(req.query);
    const queryPath = queryParsed.success ? queryParsed.data.path : "/";

    if (!(await verifyProjectOwnership(paramsParsed.data.id, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const resolvedPath = safePath(paramsParsed.data.id, queryPath);
    if (!resolvedPath) return void res.status(400).json({ error: "Invalid path" });

    try {
      const entries = await fs.readdir(resolvedPath, { withFileTypes: true });
      const files = await Promise.all(
        entries
          .filter((e) => !e.name.startsWith(".git"))
          .map(async (e) => {
            const fullPath = path.join(resolvedPath, e.name);
            const relativePath = path.relative(getProjectDir(paramsParsed.data.id), fullPath);
            let size: number | null = null;
            let modifiedAt: Date | null = null;
            if (!e.isDirectory()) {
              try {
                const stat = await fs.stat(fullPath);
                size = stat.size;
                modifiedAt = stat.mtime;
              } catch {}
            }
            return {
              name: e.name,
              path: "/" + relativePath.replace(/\\/g, "/"),
              isDirectory: e.isDirectory(),
              size,
              modifiedAt,
            };
          })
      );

      // Sort: directories first, then files alphabetically
      files.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      return void res.json(files);
    } catch {
      return void res.status(404).json({ error: "Path not found" });
    }
  } catch (err) {
    req.log.error({ err }, "List files failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /projects/:id/files/upload
router.post("/projects/:id/files/upload", requireAuth, async (req, res) => {
  try {
    const paramsParsed = UploadProjectFileParams.safeParse(req.params);
    if (!paramsParsed.success) return void res.status(400).json({ error: "Invalid params" });

    const bodyParsed = UploadProjectFileBody.safeParse(req.body);
    if (!bodyParsed.success) return void res.status(400).json({ error: "Invalid request body" });

    if (!(await verifyProjectOwnership(paramsParsed.data.id, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const { path: filePath, content, encoding } = bodyParsed.data;
    const resolvedPath = safePath(paramsParsed.data.id, filePath);
    if (!resolvedPath) return void res.status(400).json({ error: "Invalid file path" });

    await fs.mkdir(path.dirname(resolvedPath), { recursive: true });

    if (encoding === "base64") {
      const buffer = Buffer.from(content, "base64");
      await fs.writeFile(resolvedPath, buffer);
    } else {
      await fs.writeFile(resolvedPath, content, "utf-8");
    }

    return void res.json({ success: true, message: "File uploaded" });
  } catch (err) {
    req.log.error({ err }, "Upload file failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// GET /projects/:id/files/read
router.get("/projects/:id/files/read", requireAuth, async (req, res) => {
  try {
    const paramsParsed = ReadProjectFileParams.safeParse(req.params);
    if (!paramsParsed.success) return void res.status(400).json({ error: "Invalid params" });

    const queryParsed = ReadProjectFileQueryParams.safeParse(req.query);
    if (!queryParsed.success) return void res.status(400).json({ error: "Missing path parameter" });

    if (!(await verifyProjectOwnership(paramsParsed.data.id, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const resolvedPath = safePath(paramsParsed.data.id, queryParsed.data.path);
    if (!resolvedPath) return void res.status(400).json({ error: "Invalid file path" });

    try {
      const content = await fs.readFile(resolvedPath, "utf-8");
      return void res.json({
        path: queryParsed.data.path,
        content,
        encoding: "utf-8",
      });
    } catch {
      return void res.status(404).json({ error: "File not found" });
    }
  } catch (err) {
    req.log.error({ err }, "Read file failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /projects/:id/files/write
router.post("/projects/:id/files/write", requireAuth, async (req, res) => {
  try {
    const paramsParsed = WriteProjectFileParams.safeParse(req.params);
    if (!paramsParsed.success) return void res.status(400).json({ error: "Invalid params" });

    const bodyParsed = WriteProjectFileBody.safeParse(req.body);
    if (!bodyParsed.success) return void res.status(400).json({ error: "Invalid request body" });

    if (!(await verifyProjectOwnership(paramsParsed.data.id, req.user!.id))) {
      return void res.status(404).json({ error: "Project not found" });
    }

    const resolvedPath = safePath(paramsParsed.data.id, bodyParsed.data.path);
    if (!resolvedPath) return void res.status(400).json({ error: "Invalid file path" });

    await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
    await fs.writeFile(resolvedPath, bodyParsed.data.content, "utf-8");

    return void res.json({ success: true, message: "File saved" });
  } catch (err) {
    req.log.error({ err }, "Write file failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
