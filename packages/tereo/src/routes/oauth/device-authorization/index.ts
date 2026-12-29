import { deviceAuthorizationHandler } from "./controllers.js";
import { Router } from "express";

const deviceAuthorizationRouter = Router();

deviceAuthorizationRouter.post("/", deviceAuthorizationHandler);

export default deviceAuthorizationRouter;
