import mongoose from "mongoose";

const bookingSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Doctor",
      required: true,
    },
    slotId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Slot",
      required: true,
    },
    appointmentDate: {
      type: String,
      required: true,
    },
    tokenNumber: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ["confirmed", "completed", "cancelled", "no_show"],
      default: "confirmed",
    },
  },
  { timestamps: true }
);

// A customer may only hold one active booking for a given slot. The partial
// index still allows them to book that slot again after cancelling it.
bookingSchema.index(
  { customerId: 1, slotId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "confirmed" },
  }
);
bookingSchema.index({ doctorId: 1, appointmentDate: 1, status: 1 });
bookingSchema.index({ appointmentDate: 1, status: 1 });

const Booking = mongoose.model("Booking", bookingSchema);

export default Booking;
