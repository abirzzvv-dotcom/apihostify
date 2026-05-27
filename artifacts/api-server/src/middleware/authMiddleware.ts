import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";
import crypto from "node:crypto";

const JWT_SECRET = process.env["JWT_SECRET"] || process.env["SESSION_SECRET"] || "dev-secret-change-in-production";

export interface AuthUser {
  id: string;
  username: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: "30d",
  });
}

export function verifyToken(token: string): AuthUser {
  const payload = jwt.verify(token, JWT_SECRET) as { id: string; username: string };
  return { id: payload.id, username: payload.username };
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers["authorization"];
    if (!authHeader) {
      res.status(401).json({ error: "No authorization header" });
      return;
    }

    // Support both Bearer JWT and ApiKey formats
    if (authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7);
      try {
        req.user = verifyToken(token);
        next();
        return;
      } catch {
        // Try as API key if JWT fails
      }
    }

    // Try API key auth
    const rawKey = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : authHeader.startsWith("ApiKey ")
        ? authHeader.slice(7)
        : authHeader;

    if (rawKey.startsWith("txh_")) {
      const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
      const result = await pool.query(
        `SELECT ak.id, u.id as user_id, u.username
         FROM api_keys ak
         JOIN users u ON ak.user_id = u.id
         WHERE ak.key_hash = $1`,
        [keyHash]
      );
      if (result.rows.length > 0) {
        req.user = { id: result.rows[0].user_id, username: result.rows[0].username };
        next();
        return;
      }
    }

    res.status(401).json({ error: "Invalid or expired token" });
  } catch (err) {
    res.status(401).json({ error: "Authentication failed" });
  }
}
