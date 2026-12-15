import { idempotent } from "../../../../../middleware/idempotency.js";
import { Router } from "express";
import {
  approveDeviceApproval,
  denyDeviceApproval,
  getDeviceApproval,
} from "./controllers.js";

const deviceApprovalRouter = Router({ mergeParams: true });

deviceApprovalRouter.post("/approve", idempotent, approveDeviceApproval);
deviceApprovalRouter.post("/deny", idempotent, denyDeviceApproval);

deviceApprovalRouter.get("/", getDeviceApproval);

export default deviceApprovalRouter;
