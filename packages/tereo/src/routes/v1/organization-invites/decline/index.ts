import { limitDecline } from "../middleware.js";
import { postDecline } from "./controllers.js";
import { Router } from "express";

const declineRouter = Router();

declineRouter.post("/", limitDecline, postDecline);

export default declineRouter;
