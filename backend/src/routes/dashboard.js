const express = require("express");
const Appointment = require("../models/Appointment");
const User = require("../models/User");
const { authenticate } = require("../middleware/auth");
const router = express.Router();
router.use(authenticate);

router.get("/admin", async (req, res, next) => {
  try {
    if (req.user.role !== "admin") return res.status(403).json({ message: "Admin access required." });
    const start = new Date(new Date().toISOString().slice(0, 10));
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
    const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const [todayAppointments, activeDoctors, waitingPatients, monthCompleted] = await Promise.all([
      Appointment.countDocuments({ appointmentDate: { $gte: start, $lt: end }, status: { $ne: "cancelled" } }),
      User.countDocuments({ role: "doctor", active: true }),
      Appointment.countDocuments({ appointmentDate: { $gte: start, $lt: end }, status: "waiting" }),
      Appointment.countDocuments({ appointmentDate: { $gte: monthStart, $lt: end }, status: "completed" }),
    ]);
    res.json({ todayAppointments, activeDoctors, waitingPatients, monthCompleted });
  } catch (error) { next(error); }
});
router.get("/doctor", async (req, res, next) => {
  try {
    if (req.user.role !== "doctor") return res.status(403).json({ message: "Doctor access required." });
    const start = new Date(new Date().toISOString().slice(0, 10));
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
    const base = { doctor: req.user.id, appointmentDate: { $gte: start, $lt: end } };
    const [todayAppointments, waitingPatients, completedToday] = await Promise.all([
      Appointment.countDocuments({ ...base, status: { $ne: "cancelled" } }),
      Appointment.countDocuments({ ...base, status: "waiting" }),
      Appointment.countDocuments({ ...base, status: "completed" }),
    ]);
    res.json({ todayAppointments, waitingPatients, completedToday });
  } catch (error) { next(error); }
});
module.exports = router;
