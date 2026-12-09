const mongoose = require("mongoose");

const appointmentSchema = new mongoose.Schema({
  patientName: { type: String, required: true, trim: true, maxlength: 120 },
  patientEmail: { type: String, trim: true, lowercase: true, default: "" },
  doctor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  slot: { type: mongoose.Schema.Types.ObjectId, ref: "Slot", required: true },
  appointmentDate: { type: Date, required: true, index: true },
  reason: { type: String, trim: true, maxlength: 500, default: "" },
  status: { type: String, enum: ["waiting", "confirmed", "in-progress", "completed", "no-show", "cancelled"], default: "waiting", index: true },
  queueNumber: { type: Number, required: true },
}, { timestamps: true });
appointmentSchema.index({ slot: 1, queueNumber: 1 }, { unique: true });

module.exports = mongoose.model("Appointment", appointmentSchema);
