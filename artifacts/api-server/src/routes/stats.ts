import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { getSystemStats } from "../services/systemStats.js";

const router = Router();

// GET /stats
router.get("/stats", requireAuth, async (req, res) => {
  try {
    const stats = await getSystemStats(req.user!.id);
    return void res.json(stats);
  } catch (err) {
    req.log.error({ err }, "Get stats failed");
    return void res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
