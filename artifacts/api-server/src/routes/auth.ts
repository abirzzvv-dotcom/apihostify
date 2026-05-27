import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { pool } from "../db/pool.js";
import { signToken, requireAuth } from "../middleware/authMiddleware.js";
import { authRateLimit } from "../middleware/rateLimiter.js";
import {
  LoginBody,
  RegisterBody,
  CreateApiKeyBody,
  DeleteApiKeyParams,
} from "@workspace/api-zod";

const router = Router();

// POST /auth/login
router.post("/auth/login", authRateLimit, async (req, res) => {
  try {
    const parsed = LoginBody.safeParse(req.body);
    if (!parsed.success) {
      return void res.status(400).json({ error: "Invalid request body" });
    }
    const { username, password } = parsed.data;

    const result = await pool.query(
      "SELECT id, username, password_hash FROM users WHERE username = $1",
      [username]
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return void res.status(401).json({ error: "Invalid credentials" });
    }

    const token = signToken({ id: user.id, username: user.username });
    return void res.json({
      token,
      user: { id: user.id, username: user.username, createdAt: user.created_at },
    });
  } catch (err) {
    req.log.error({ err }, "Login failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /auth/register
router.post("/auth/register", authRateLimit, async (req, res) => {
  try {
    const parsed = RegisterBody.safeParse(req.body);
    if (!parsed.success) {
      return void res.status(400).json({ error: "Invalid request body" });
    }
    const { username, password } = parsed.data;

    if (username.length < 3 || username.length > 32) {
      return void res.status(400).json({ error: "Username must be 3-32 characters" });
    }
    if (password.length < 6) {
      return void res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    // Check if first user (becomes admin)
    const countResult = await pool.query("SELECT COUNT(*) as count FROM users");
    const isFirst = parseInt(countResult.rows[0].count) === 0;

    // Check username taken
    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return void res.status(409).json({ error: "Username already taken" });
    }

    // Only allow registration if no users exist (first user) or via admin
    if (!isFirst) {
      return void res.status(403).json({ error: "Registration is disabled. Contact admin." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const newUser = await pool.query(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username, created_at",
      [username, passwordHash]
    );
    const user = newUser.rows[0];

    const token = signToken({ id: user.id, username: user.username });
    return void res.status(201).json({
      token,
      user: { id: user.id, username: user.username, createdAt: user.created_at },
    });
  } catch (err) {
    req.log.error({ err }, "Register failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// GET /auth/me
router.get("/auth/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, username, created_at FROM users WHERE id = $1",
      [req.user!.id]
    );
    const user = result.rows[0];
    if (!user) return void res.status(404).json({ error: "User not found" });
    return void res.json({ id: user.id, username: user.username, createdAt: user.created_at });
  } catch (err) {
    req.log.error({ err }, "Get me failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// GET /auth/apikeys
router.get("/auth/apikeys", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, name, key_prefix, created_at FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user!.id]
    );
    return void res.json(
      result.rows.map((r) => ({
        id: r.id,
        name: r.name,
        keyPrefix: r.key_prefix,
        createdAt: r.created_at,
      }))
    );
  } catch (err) {
    req.log.error({ err }, "Get API keys failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// POST /auth/apikeys
router.post("/auth/apikeys", requireAuth, async (req, res) => {
  try {
    const parsed = CreateApiKeyBody.safeParse(req.body);
    if (!parsed.success) {
      return void res.status(400).json({ error: "Invalid request body" });
    }
    const { name } = parsed.data;

    const rawKey = `txh_${crypto.randomBytes(32).toString("hex")}`;
    const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
    const keyPrefix = rawKey.slice(0, 12) + "...";

    const result = await pool.query(
      `INSERT INTO api_keys (user_id, name, key_hash, key_prefix)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, created_at`,
      [req.user!.id, name, keyHash, keyPrefix]
    );
    const key = result.rows[0];

    return void res.status(201).json({
      id: key.id,
      name: key.name,
      key: rawKey,
      createdAt: key.created_at,
    });
  } catch (err) {
    req.log.error({ err }, "Create API key failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// DELETE /auth/apikeys/:id
router.delete("/auth/apikeys/:id", requireAuth, async (req, res) => {
  try {
    const parsed = DeleteApiKeyParams.safeParse(req.params);
    if (!parsed.success) {
      return void res.status(400).json({ error: "Invalid params" });
    }

    await pool.query(
      "DELETE FROM api_keys WHERE id = $1 AND user_id = $2",
      [parsed.data.id, req.user!.id]
    );
    return void res.json({ success: true, message: "API key deleted" });
  } catch (err) {
    req.log.error({ err }, "Delete API key failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
