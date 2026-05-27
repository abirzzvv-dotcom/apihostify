import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { pool } from "../db/pool.js";
import { signToken, requireAuth } from "../middleware/authMiddleware.js";
import { authRateLimit } from "../middleware/rateLimiter.js";
import { sendVerificationEmail, sendPasswordResetEmail, isEmailConfigured } from "../services/emailService.js";

const router = Router();

// ─── Helpers ─────────────────────────────────────────────────────────────────

function generateCode(length = 6): string {
  return crypto.randomInt(100000, 999999).toString().padStart(length, "0");
}

async function createVerificationToken(
  userId: string,
  type: "email_verify" | "password_reset",
  expiresInMs: number
): Promise<string> {
  const token = crypto.randomBytes(32).toString("hex");
  const code = generateCode(6);
  const fullToken = `${code}-${token}`;

  await pool.query(
    `INSERT INTO verification_tokens (user_id, token, type, expires_at)
     VALUES ($1, $2, $3, NOW() + ($4 * interval '1 millisecond'))`,
    [userId, fullToken, type, expiresInMs]
  );

  return fullToken;
}

// ─── POST /auth/register ──────────────────────────────────────────────────────
router.post("/auth/register", authRateLimit, async (req, res) => {
  try {
    const { username, password, email } = req.body as Record<string, string>;

    if (!username || !password) {
      return void res.status(400).json({ error: "Username and password are required" });
    }
    if (username.length < 3 || username.length > 32) {
      return void res.status(400).json({ error: "Username must be 3-32 characters" });
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
      return void res.status(400).json({ error: "Username may only contain letters, numbers, underscores and hyphens" });
    }
    if (password.length < 6) {
      return void res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return void res.status(400).json({ error: "Invalid email address" });
    }

    // Only the first user can self-register; subsequent users need admin
    const countResult = await pool.query("SELECT COUNT(*) as count FROM users");
    const isFirst = parseInt(countResult.rows[0].count) === 0;

    if (!isFirst) {
      return void res.status(403).json({ error: "Registration is disabled. Contact the admin to create an account." });
    }

    // Uniqueness checks
    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return void res.status(409).json({ error: "Username already taken" });
    }
    if (email) {
      const emailCheck = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
      if (emailCheck.rows.length > 0) {
        return void res.status(409).json({ error: "Email already registered" });
      }
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const newUser = await pool.query(
      `INSERT INTO users (username, email, password_hash, is_admin, email_verified)
       VALUES ($1, $2, $3, TRUE, $4)
       RETURNING id, username, email, email_verified, is_admin, created_at`,
      [username, email ?? null, passwordHash, email ? false : true]
    );
    const user = newUser.rows[0];

    // Send verification email if email provided
    let emailSent = false;
    if (email && isEmailConfigured()) {
      const token = await createVerificationToken(user.id, "email_verify", 24 * 60 * 60 * 1000);
      const code = token.split("-")[0];
      emailSent = await sendVerificationEmail(email, username, code);
    }

    const jwtToken = signToken({ id: user.id, username: user.username });
    return void res.status(201).json({
      token: jwtToken,
      user: {
        id: user.id,
        username: user.username,
        email: user.email ?? null,
        emailVerified: user.email_verified,
        isAdmin: user.is_admin,
        createdAt: user.created_at,
      },
      emailSent,
    });
  } catch (err) {
    req.log.error({ err }, "Register failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/login ─────────────────────────────────────────────────────────
router.post("/auth/login", authRateLimit, async (req, res) => {
  try {
    const { username, password } = req.body as Record<string, string>;
    if (!username || !password) {
      return void res.status(400).json({ error: "Username and password are required" });
    }

    // Allow login by username OR email
    const result = await pool.query(
      `SELECT id, username, email, password_hash, email_verified, is_admin, created_at
       FROM users WHERE username = $1 OR email = $1`,
      [username]
    );
    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return void res.status(401).json({ error: "Invalid credentials" });
    }

    const token = signToken({ id: user.id, username: user.username });
    return void res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email ?? null,
        emailVerified: user.email_verified,
        isAdmin: user.is_admin,
        createdAt: user.created_at,
      },
    });
  } catch (err) {
    req.log.error({ err }, "Login failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── GET /auth/me ─────────────────────────────────────────────────────────────
router.get("/auth/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, email_verified, is_admin, created_at
       FROM users WHERE id = $1`,
      [req.user!.id]
    );
    const user = result.rows[0];
    if (!user) return void res.status(404).json({ error: "User not found" });

    return void res.json({
      id: user.id,
      username: user.username,
      email: user.email ?? null,
      emailVerified: user.email_verified,
      isAdmin: user.is_admin,
      createdAt: user.created_at,
    });
  } catch (err) {
    req.log.error({ err }, "Get me failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/verify-email ──────────────────────────────────────────────────
router.post("/auth/verify-email", authRateLimit, async (req, res) => {
  try {
    const { code } = req.body as { code?: string };
    if (!code) return void res.status(400).json({ error: "Code is required" });

    // Find token starting with this code
    const result = await pool.query(
      `SELECT vt.id, vt.user_id, vt.expires_at, vt.used_at
       FROM verification_tokens vt
       WHERE vt.token LIKE $1
         AND vt.type = 'email_verify'
         AND vt.used_at IS NULL
         AND vt.expires_at > NOW()`,
      [`${code}-%`]
    );

    if (!result.rows.length) {
      return void res.status(400).json({ error: "Invalid or expired verification code" });
    }

    const tokenRow = result.rows[0];

    await pool.query("UPDATE verification_tokens SET used_at = NOW() WHERE id = $1", [tokenRow.id]);
    await pool.query(
      "UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1",
      [tokenRow.user_id]
    );

    return void res.json({ success: true, message: "Email verified successfully" });
  } catch (err) {
    req.log.error({ err }, "Email verify failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/resend-verification ───────────────────────────────────────────
router.post("/auth/resend-verification", requireAuth, authRateLimit, async (req, res) => {
  try {
    const user = await pool.query(
      "SELECT id, username, email, email_verified FROM users WHERE id = $1",
      [req.user!.id]
    );
    const u = user.rows[0];
    if (!u) return void res.status(404).json({ error: "User not found" });
    if (u.email_verified) return void res.status(400).json({ error: "Email already verified" });
    if (!u.email) return void res.status(400).json({ error: "No email address on file" });

    if (!isEmailConfigured()) {
      return void res.status(503).json({ error: "Email service not configured" });
    }

    // Invalidate existing tokens
    await pool.query(
      "UPDATE verification_tokens SET used_at = NOW() WHERE user_id = $1 AND type = 'email_verify' AND used_at IS NULL",
      [u.id]
    );

    const token = await createVerificationToken(u.id, "email_verify", 24 * 60 * 60 * 1000);
    const code = token.split("-")[0];
    await sendVerificationEmail(u.email, u.username, code);

    return void res.json({ success: true, message: "Verification email sent" });
  } catch (err) {
    req.log.error({ err }, "Resend verification failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/forgot-password ───────────────────────────────────────────────
router.post("/auth/forgot-password", authRateLimit, async (req, res) => {
  try {
    const { email } = req.body as { email?: string };
    if (!email) return void res.status(400).json({ error: "Email is required" });

    // Always return success to prevent email enumeration
    const result = await pool.query(
      "SELECT id, username, email FROM users WHERE email = $1",
      [email]
    );

    if (result.rows.length && isEmailConfigured()) {
      const user = result.rows[0];

      // Invalidate existing reset tokens
      await pool.query(
        "UPDATE verification_tokens SET used_at = NOW() WHERE user_id = $1 AND type = 'password_reset' AND used_at IS NULL",
        [user.id]
      );

      const token = await createVerificationToken(user.id, "password_reset", 60 * 60 * 1000);
      const code = token.split("-")[0];
      await sendPasswordResetEmail(user.email, user.username, code);
    }

    return void res.json({ success: true, message: "If that email exists, a reset link has been sent" });
  } catch (err) {
    req.log.error({ err }, "Forgot password failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/reset-password ────────────────────────────────────────────────
router.post("/auth/reset-password", authRateLimit, async (req, res) => {
  try {
    const { code, newPassword } = req.body as { code?: string; newPassword?: string };
    if (!code || !newPassword) {
      return void res.status(400).json({ error: "Code and new password are required" });
    }
    if (newPassword.length < 6) {
      return void res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    const result = await pool.query(
      `SELECT vt.id, vt.user_id FROM verification_tokens vt
       WHERE vt.token LIKE $1
         AND vt.type = 'password_reset'
         AND vt.used_at IS NULL
         AND vt.expires_at > NOW()`,
      [`${code}-%`]
    );

    if (!result.rows.length) {
      return void res.status(400).json({ error: "Invalid or expired reset code" });
    }

    const tokenRow = result.rows[0];
    const passwordHash = await bcrypt.hash(newPassword, 12);

    await pool.query("UPDATE verification_tokens SET used_at = NOW() WHERE id = $1", [tokenRow.id]);
    await pool.query(
      "UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2",
      [passwordHash, tokenRow.user_id]
    );

    return void res.json({ success: true, message: "Password reset successfully" });
  } catch (err) {
    req.log.error({ err }, "Reset password failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/change-password ───────────────────────────────────────────────
router.post("/auth/change-password", requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword) {
      return void res.status(400).json({ error: "Current and new password are required" });
    }
    if (newPassword.length < 6) {
      return void res.status(400).json({ error: "New password must be at least 6 characters" });
    }

    const result = await pool.query("SELECT password_hash FROM users WHERE id = $1", [req.user!.id]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
      return void res.status(401).json({ error: "Current password is incorrect" });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await pool.query(
      "UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2",
      [passwordHash, req.user!.id]
    );

    return void res.json({ success: true, message: "Password changed successfully" });
  } catch (err) {
    req.log.error({ err }, "Change password failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── GET /auth/apikeys ────────────────────────────────────────────────────────
router.get("/auth/apikeys", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, key_prefix, last_used_at, created_at
       FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user!.id]
    );
    return void res.json(
      result.rows.map((r) => ({
        id: r.id,
        name: r.name,
        keyPrefix: r.key_prefix,
        lastUsedAt: r.last_used_at ?? null,
        createdAt: r.created_at,
      }))
    );
  } catch (err) {
    req.log.error({ err }, "Get API keys failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── POST /auth/apikeys ───────────────────────────────────────────────────────
router.post("/auth/apikeys", requireAuth, async (req, res) => {
  try {
    const { name } = req.body as { name?: string };
    if (!name || name.trim().length === 0) {
      return void res.status(400).json({ error: "Name is required" });
    }

    const rawKey = `txh_${crypto.randomBytes(32).toString("hex")}`;
    const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
    const keyPrefix = rawKey.slice(0, 12) + "...";

    const result = await pool.query(
      `INSERT INTO api_keys (user_id, name, key_hash, key_prefix)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, created_at`,
      [req.user!.id, name.trim(), keyHash, keyPrefix]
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

// ─── DELETE /auth/apikeys/:id ─────────────────────────────────────────────────
router.delete("/auth/apikeys/:id", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query(
      "DELETE FROM api_keys WHERE id = $1 AND user_id = $2",
      [id, req.user!.id]
    );
    return void res.json({ success: true, message: "API key deleted" });
  } catch (err) {
    req.log.error({ err }, "Delete API key failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

// ─── GET /auth/email-config ───────────────────────────────────────────────────
router.get("/auth/email-config", requireAuth, async (req, res) => {
  return void res.json({
    configured: isEmailConfigured(),
    hasSmtp: Boolean(process.env["SMTP_HOST"]),
    hasResend: Boolean(process.env["RESEND_API_KEY"]),
  });
});

export default router;
