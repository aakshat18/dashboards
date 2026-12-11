import express from "express";
import {
  getAllAvailableDoctors,
  getDoctorDetails,
  getDoctorSlots,
  getMyDoctorProfile,
  getMyAppointments,
  updateAppointmentStatus,
  getMyQueue,
  requestLeave,
  getMyLeaveRequests,
  getDoctorDashboard,
  updateMyDoctorProfile,
  getMySlots,
  createMySlot,
  updateMySlot,
} from "../controllers/doctorController.js";
import { createBooking } from "../controllers/bookingController.js";
import { protect } from "../middleware/authMiddleware.js";
import { authorizeRoles } from "../middleware/roleMiddleware.js";
import { validateObjectIdParam } from "../middleware/validateObjectId.js";

const router = express.Router();
router.param("id", validateObjectIdParam);

router.get("/", getAllAvailableDoctors);
router.patch(
  "/profile/me",
  protect,
  authorizeRoles("doctor"),
  updateMyDoctorProfile
);

router.get(
  "/profile/me",
  protect,
  authorizeRoles("doctor"),
  getMyDoctorProfile
);
router.get("/slots/me", protect, authorizeRoles("doctor"), getMySlots);
router.post("/slots", protect, authorizeRoles("doctor"), createMySlot);
router.patch("/slots/:id", protect, authorizeRoles("doctor"), updateMySlot);
router.get(
  "/appointments/me",
  protect,
  authorizeRoles("doctor"),
  getMyAppointments
);
router.get(
  "/queue/me",
  protect,
  authorizeRoles("doctor"),
  getMyQueue
);
router.post(
  "/leave",
  protect,
  authorizeRoles("doctor"),
  requestLeave
);
router.get(
  "/leave/me",
  protect,
  authorizeRoles("doctor"),
  getMyLeaveRequests
);
router.patch(
  "/appointments/:id/status",
  protect,
  authorizeRoles("doctor"),
  updateAppointmentStatus
);
router.post(
  "/:id/book",
  protect,
  authorizeRoles("customer"),
  createBooking
);
router.get(
  "/dashboard",
  protect,
  authorizeRoles("doctor"),
  getDoctorDashboard
);
router.get("/:id/slots", getDoctorSlots);
router.get("/:id", getDoctorDetails);

export default router;


