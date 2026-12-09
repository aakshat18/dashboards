const express = require("express");
const mongoose = require("mongoose");
const Slot = require("../models/Slot");
const User = require("../models/User");
const { authenticate, allowRoles } = require("../middleware/auth");
const router = express.Router();
router.use(authenticate);

router.get("/", async (req, res, next) => {
  try {
    const filter = {};
    if (req.user.role === "doctor") filter.doctor = req.user.id;
    else if (req.query.doctor) filter.doctor = req.query.doctor;
    if (req.query.date) {
      const start = new Date(`${req.query.date}T00:00:00.000Z`);
      const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
      filter.date = { $gte: start, $lt: end };
    } else if (req.user.role === "doctor") filter.date = { $gte: new Date(new Date().toISOString().slice(0, 10)) };
    const slots = await Slot.find(filter).populate("doctor", "name specialty").sort({ date: 1, startTime: 1 });
    res.json(req.query.available === "true" ? slots.filter((slot) => slot.bookedCount < slot.capacity) : slots);
  } catch (error) { next(error); }
});

router.post("/", allowRoles("admin"), async (req, res, next) => {
  try {
    const { doctor, date, startTime, endTime, capacity } = req.body;
    if (!doctor || !date || !startTime || !endTime || !capacity) return res.status(400).json({ message: "Doctor, date, start time, end time and capacity are required." });
    if (startTime >= endTime) return res.status(400).json({ message: "End time must be later than start time." });
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate < new Date(new Date().toISOString().slice(0, 10))) return res.status(400).json({ message: "Choose a valid date that is not in the past." });
    const doctorUser = await User.findOne({ _id: doctor, role: "doctor", active: true });
    if (!doctorUser) return res.status(400).json({ message: "Choose an active doctor." });
    const slot = await Slot.create({ doctor, date: parsedDate, startTime, endTime, capacity });
    const populated = await slot.populate("doctor", "name specialty");
    req.app.get("io").emit("appointment:updated", { type: "slot-created", slotId: slot.id });
    res.status(201).json(populated);
  } catch (error) { next(error); }
});

router.delete("/:id", allowRoles("admin"), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid slot id." });
    const slot = await Slot.findById(req.params.id);
    if (!slot) return res.status(404).json({ message: "Slot not found." });
    if (slot.bookedCount > 0) return res.status(409).json({ message: "Slots with appointments cannot be removed." });
    await slot.deleteOne();
    res.json({ message: "Slot removed." });
  } catch (error) { next(error); }
});
module.exports = router;
