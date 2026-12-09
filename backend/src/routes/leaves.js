const express = require("express");
const mongoose = require("mongoose");
const LeaveRequest = require("../models/LeaveRequest");
const { authenticate, allowRoles } = require("../middleware/auth");
const router = express.Router();
router.use(authenticate);

router.get("/", async (req, res, next) => {
  try {
    const filter = req.user.role === "doctor" ? { doctor: req.user.id } : {};
    const leaves = await LeaveRequest.find(filter).populate("doctor", "name specialty").populate("reviewedBy", "name").sort({ createdAt: -1 });
    res.json(leaves);
  } catch (error) { next(error); }
});
router.post("/", allowRoles("doctor"), async (req, res, next) => {
  try {
    const { startDate, endDate, reason } = req.body;
    if (!startDate || !endDate || !reason?.trim()) return res.status(400).json({ message: "Start date, end date and reason are required." });
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start || start < new Date(new Date().toISOString().slice(0, 10))) return res.status(400).json({ message: "Choose valid leave dates that do not start in the past." });
    const leave = await LeaveRequest.create({ doctor: req.user.id, startDate: start, endDate: end, reason });
    const populated = await leave.populate("doctor", "name specialty");
    req.app.get("io").emit("appointment:updated", { type: "leave-created", leaveId: leave.id });
    res.status(201).json(populated);
  } catch (error) { next(error); }
});
router.patch("/:id", allowRoles("admin"), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!["approved", "rejected"].includes(status)) return res.status(400).json({ message: "Leave decision must be approved or rejected." });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid leave request id." });
    const leave = await LeaveRequest.findOneAndUpdate({ _id: req.params.id, status: "pending" }, { status, reviewedBy: req.user.id }, { new: true }).populate("doctor", "name specialty").populate("reviewedBy", "name");
    if (!leave) return res.status(404).json({ message: "Pending leave request not found." });
    req.app.get("io").emit("appointment:updated", { type: "leave-reviewed", leaveId: leave.id });
    res.json(leave);
  } catch (error) { next(error); }
});
module.exports = router;
