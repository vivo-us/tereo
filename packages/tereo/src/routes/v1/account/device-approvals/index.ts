import deviceApprovalRouter from "./device-approval/index.js";
import { Router } from "express";

const deviceApprovalsRouter = Router();

deviceApprovalsRouter.use("/:userCode", deviceApprovalRouter);

export default deviceApprovalsRouter;
