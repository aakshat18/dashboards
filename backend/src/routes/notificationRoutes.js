import express from "express";
import {
  getMyNotifications,
  markAllMyNotificationsAsRead,
  markMyNotificationAsRead,
} from "../controllers/notificationController.js";
import { protect } from "../middleware/authMiddleware.js";
import { validateObjectIdParam } from "../middleware/validateObjectId.js";

const router = express.Router();
router.param("id", validateObjectIdParam);

router.use(protect);
router.get("/", getMyNotifications);
router.patch("/read-all", markAllMyNotificationsAsRead);
router.patch("/:id/read", markMyNotificationAsRead);

export default router;
