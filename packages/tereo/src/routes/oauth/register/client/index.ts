import { Router } from "express";
import {
  deleteRegistration,
  readRegistration,
  updateRegistration,
} from "./controllers.js";

const clientRouter = Router({ mergeParams: true });

clientRouter.get("/", readRegistration);
clientRouter.put("/", updateRegistration);
clientRouter.delete("/", deleteRegistration);

export default clientRouter;
