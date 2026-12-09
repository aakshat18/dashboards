const express = require("express");
const User = require("../models/User");
const { authenticate, allowRoles } = require("../middleware/auth");
const router = express.Router();
router.use(authenticate, allowRoles("admin"));

router.get("/", async (req, res, next) => {
  try {
    const doctors = await User.find({ role: "doctor" }).select("-password").sort({ name: 1 });
    res.json(doctors);
  } catch (error) { next(error); }
});
router.post("/", async (req, res, next) => {
  try {
    const { name, email, password, specialty, phone } = req.body;
    if (!name || !email || !password || !specialty) return res.status(400).json({ message: "Name, email, password and specialty are required." });
    if (String(password).length < 8) return res.status(400).json({ message: "Password must contain at least 8 characters." });
    const doctor = await User.create({ name, email, password, specialty, phone, role: "doctor" });
    res.status(201).json(await User.findById(doctor.id).select("-password"));
  } catch (error) { next(error); }
});
router.patch("/:id", async (req, res, next) => {
  try {
    const updates = {};
    for (const key of ["name", "email", "specialty", "phone", "active"]) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    const doctor = await User.findOneAndUpdate({ _id: req.params.id, role: "doctor" }, updates, { new: true, runValidators: true }).select("-password");
    if (!doctor) return res.status(404).json({ message: "Doctor not found." });
    res.json(doctor);
  } catch (error) { next(error); }
});

module.exports = router;
