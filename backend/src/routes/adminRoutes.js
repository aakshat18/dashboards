import express from "express";
import {
  createDoctor,
  createAdmin,
  getAllDoctors,
  getDoctorById,
  updateDoctor,
  updateDoctorStatus,
  createSlot,
  getAllSlots,
  updateSlotStatus,
  getAllBookings,
  getBookingById,
  cancelBookingByAdmin,
  resetDoctorPassword,
  getAllLeaveRequests,
  reviewLeaveRequest,
  getAdminDashboard,
} from "../controllers/adminController.js";
import { createBooking } from "../controllers/bookingController.js";
import { protect } from "../middleware/authMiddleware.js";
import { authorizeRoles } from "../middleware/roleMiddleware.js";
import { validateObjectIdParam } from "../middleware/validateObjectId.js";

const router = express.Router();
router.param("id", validateObjectIdParam);

router.get(
  "/dashboard",
  protect,
  authorizeRoles("admin"),
  getAdminDashboard
);

router.get("/doctors", protect, authorizeRoles("admin"), getAllDoctors);
router.get("/doctors/:id", protect, authorizeRoles("admin"), getDoctorById);
router.patch("/doctors/:id/status", protect, authorizeRoles("admin"), updateDoctorStatus);
router.patch("/doctors/:id/password", protect, authorizeRoles("admin"), resetDoctorPassword);
router.patch("/doctors/:id", protect, authorizeRoles("admin"), updateDoctor);
router.post("/doctors", protect, authorizeRoles("admin"), createDoctor);
router.post("/admins", protect, authorizeRoles("admin"), createAdmin);
router.post("/slots", protect, authorizeRoles("admin"), createSlot);
router.get("/slots", protect, authorizeRoles("admin"), getAllSlots);
router.patch("/slots/:id/status", protect, authorizeRoles("admin"), updateSlotStatus);
router.post("/bookings", protect, authorizeRoles("admin"), createBooking);
router.get("/bookings", protect, authorizeRoles("admin"), getAllBookings);
router.get("/bookings/:id", protect, authorizeRoles("admin"), getBookingById);
router.patch("/bookings/:id/cancel", protect, authorizeRoles("admin"), cancelBookingByAdmin);
router.get(
  "/leaves",
  protect,
  authorizeRoles("admin"),
  getAllLeaveRequests
);
router.patch(
  "/leaves/:id/review",
  protect,
  authorizeRoles("admin"),
  reviewLeaveRequest
);

export default router;

