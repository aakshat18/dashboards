import mongoose from "mongoose";

const slotSchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Doctor",
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    startTime: {
      type: String,
      required: true,
    },
    endTime: {
      type: String,
      required: true,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
    },
    bookedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

slotSchema.index(
  { doctorId: 1, date: 1, startTime: 1 },
  { unique: true }
);
slotSchema.index({ date: 1, isActive: 1 });
slotSchema.index({ doctorId: 1, date: 1, startTime: 1, endTime: 1 });

const Slot = mongoose.model("Slot", slotSchema);

export default Slot;
