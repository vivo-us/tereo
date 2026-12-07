import { limitAccept } from "../middleware.js";
import { postAccept } from "./controllers.js";
import { Router } from "express";

const acceptRouter = Router();

acceptRouter.post("/", limitAccept, postAccept);

export default acceptRouter;
