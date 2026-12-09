const express = require("express");
const mongoose = require("mongoose");
const Appointment = require("../models/Appointment");
const Slot = require("../models/Slot");
const User = require("../models/User");
const { authenticate, allowRoles } = require("../middleware/auth");
const router = express.Router();
router.use(authenticate);

router.get("/", async (req, res, next) => {
  try {
    const filter = req.user.role === "doctor" ? { doctor: req.user.id } : {};
    if (req.query.date) {
      const start = new Date(`${req.query.date}T00:00:00.000Z`);
      const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
      filter.appointmentDate = { $gte: start, $lt: end };
    }
    if (req.query.status) filter.status = req.query.status;
    const appointments = await Appointment.find(filter).populate("doctor", "name specialty").populate("slot", "startTime endTime").sort({ appointmentDate: 1, queueNumber: 1 });
    res.json(appointments);
  } catch (error) { next(error); }
});

router.post("/", allowRoles("admin"), async (req, res, next) => {
  let claimedSlotId;
  try {
    const { patientName, patientEmail = "", doctor, slot: slotId, reason = "" } = req.body;
    if (!patientName || !doctor || !slotId) return res.status(400).json({ message: "Patient name, doctor and appointment slot are required." });
    if (!mongoose.isValidObjectId(doctor) || !mongoose.isValidObjectId(slotId)) return res.status(400).json({ message: "Choose a valid doctor and appointment slot." });
    const activeDoctor = await User.exists({ _id: doctor, role: "doctor", active: true });
    if (!activeDoctor) return res.status(400).json({ message: "Choose an active doctor." });
    const slot = await Slot.findOneAndUpdate(
      { _id: slotId, doctor, $expr: { $lt: ["$bookedCount", "$capacity"] } },
      { $inc: { bookedCount: 1 } },
      { new: true },
    );
    if (!slot) return res.status(409).json({ message: "This slot is full or no longer available." });
    claimedSlotId = slot.id;
    const created = await Appointment.create({
      patientName, patientEmail, doctor, slot: slot.id, appointmentDate: slot.date, reason,
      status: "waiting", queueNumber: slot.bookedCount,
    });
    const appointment = await Appointment.findById(created.id).populate("doctor", "name specialty").populate("slot", "startTime endTime");
    claimedSlotId = null;
    req.app.get("io").emit("appointment:updated", { type: "created", appointmentId: appointment.id });
    req.app.get("io").emit("queue:updated", { doctorId: doctor });
    res.status(201).json(appointment);
  } catch (error) {
    if (claimedSlotId) {
      try { await Slot.updateOne({ _id: claimedSlotId, bookedCount: { $gt: 0 } }, { $inc: { bookedCount: -1 } }); }
      catch (rollbackError) { return next(rollbackError); }
    }
    next(error);
  }
});

router.patch("/:id/status", async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowed = ["waiting", "confirmed", "in-progress", "completed", "no-show", "cancelled"];
    if (!allowed.includes(status)) return res.status(400).json({ message: "Invalid appointment status." });
    const filter = { _id: req.params.id };
    if (req.user.role === "doctor") filter.doctor = req.user.id;
    else if (req.user.role !== "admin") return res.status(403).json({ message: "You do not have permission to do this." });
    const appointment = await Appointment.findOneAndUpdate(filter, { status }, { new: true, runValidators: true }).populate("doctor", "name specialty").populate("slot", "startTime endTime");
    if (!appointment) return res.status(404).json({ message: "Appointment not found." });
    req.app.get("io").emit("appointment:updated", { type: "status-changed", appointmentId: appointment.id, status });
    req.app.get("io").emit("queue:updated", { doctorId: appointment.doctor.id });
    res.json(appointment);
  } catch (error) { next(error); }
});

module.exports = router;
