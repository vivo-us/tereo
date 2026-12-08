import { idempotent } from "../../../../../middleware/idempotency.js";
import { postAccept, postDecline } from "./controllers.js";
import { Router } from "express";

const inviteRouter = Router({ mergeParams: true });

inviteRouter.post("/accept", idempotent, postAccept);
inviteRouter.post("/decline", idempotent, postDecline);

export default inviteRouter;
