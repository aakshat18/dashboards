const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { authenticate } = require("../middleware/auth");
const router = express.Router();

router.post("/login", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!email || !password) return res.status(400).json({ message: "Email and password are required." });
    const user = await User.findOne({ email }).select("+password");
    if (!user || !user.active || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: "Invalid email or password." });
    }
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required.");
    const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "12h" });
    res.json({ token, user: { _id: user.id, name: user.name, email: user.email, role: user.role, specialty: user.specialty, phone: user.phone } });
  } catch (error) { next(error); }
});

router.get("/me", authenticate, (req, res) => res.json(req.user));
router.patch("/profile", authenticate, async (req, res, next) => {
  try {
    const updates = {};
    for (const key of ["name", "phone", "specialty"]) {
      if (req.body[key] !== undefined) updates[key] = String(req.body[key]).trim();
    }
    if (!updates.name && req.body.name !== undefined) return res.status(400).json({ message: "Name cannot be empty." });
    const user = await User.findByIdAndUpdate(req.user.id, updates, { new: true, runValidators: true }).select("-password");
    res.json(user);
  } catch (error) { next(error); }
});

module.exports = router;
