import { idempotentNoStore } from "../../../../middleware/idempotency.js";
import { uploadPhoto, deletePhoto } from "./controllers.js";
import { handleMulterErrors } from "./middleware.js";
import { Router } from "express";

const photoRouter = Router();

// Multer first, so the key covers the file. The answer holds a signed URL.
photoRouter.post("/", handleMulterErrors, idempotentNoStore, uploadPhoto);
photoRouter.delete("/", deletePhoto);

export default photoRouter;
