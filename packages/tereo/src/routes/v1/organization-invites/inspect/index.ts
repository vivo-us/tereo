import { limitInspect } from "../middleware.js";
import { postInspect } from "./controllers.js";
import { Router } from "express";

const inspectRouter = Router();

inspectRouter.post("/", limitInspect, postInspect);

export default inspectRouter;
