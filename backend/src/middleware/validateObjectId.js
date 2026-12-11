import mongoose from "mongoose";

export function validateObjectIdParam(req, res, next, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid resource ID" });
  }
  return next();
}
