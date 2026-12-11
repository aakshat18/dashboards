import mongoose from "mongoose";

const queueCounterSchema = new mongoose.Schema(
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
    lastTokenNumber: {
      type: Number,
      default: 0,
    },
    currentTokenNumber: {
      type: Number,
      default: 1,
    },
  },
  { timestamps: true }
);

queueCounterSchema.index(
  { doctorId: 1, date: 1 },
  { unique: true }
);

const QueueCounter = mongoose.model(
  "QueueCounter",
  queueCounterSchema
);

export default QueueCounter;
