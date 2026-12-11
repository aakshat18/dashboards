import express from "express";
import {
  getMyBookings,
  getBookingById,
  cancelBooking,
  getMyNotifications,
  markNotificationAsRead,
  rescheduleBooking,
  getMyQueueStatus,
} from "../controllers/bookingController.js";
import { protect } from "../middleware/authMiddleware.js";
import { authorizeRoles } from "../middleware/roleMiddleware.js";
import { validateObjectIdParam } from "../middleware/validateObjectId.js";

const router = express.Router();
router.param("id", validateObjectIdParam);

router.get("/my", protect, authorizeRoles("customer"), getMyBookings);

router.get(
  "/notifications",
  protect,
  authorizeRoles("customer"),
  getMyNotifications
);

router.patch(
  "/notifications/:id/read",
  protect,
  authorizeRoles("customer"),
  markNotificationAsRead
);

router.patch(
  "/:id/reschedule",
  protect,
  authorizeRoles("customer"),
  rescheduleBooking
);

router.get(
  "/:id/queue",
  protect,
  authorizeRoles("customer"),
  getMyQueueStatus
);

router.get("/:id", protect, authorizeRoles("customer"), getBookingById);

router.patch(
  "/:id/cancel",
  protect,
  authorizeRoles("customer"),
  cancelBooking
);

export default router;
