import { listDevices } from "./controllers.js";
import deviceRouter from "./device/index.js";
import { Router } from "express";

const devicesRouter = Router();

devicesRouter.use("/:deviceId", deviceRouter);

devicesRouter.get("/", listDevices);

export default devicesRouter;
