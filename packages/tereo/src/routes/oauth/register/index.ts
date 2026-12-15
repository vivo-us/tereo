import { registerHandler } from "./controllers.js";
import clientRouter from "./client/index.js";
import { Router } from "express";

const registerRouter = Router();

registerRouter.use("/:clientId", clientRouter);

registerRouter.post("/", registerHandler);

export default registerRouter;
