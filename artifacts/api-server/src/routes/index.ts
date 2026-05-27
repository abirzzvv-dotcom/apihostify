import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";
import projectsRouter from "./projects.js";
import filesRouter from "./files.js";
import statsRouter from "./stats.js";
import terminalRouter from "./terminal.js";
import deploymentsRouter from "./deployments.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(projectsRouter);
router.use(filesRouter);
router.use(statsRouter);
router.use(terminalRouter);
router.use(deploymentsRouter);

export default router;
