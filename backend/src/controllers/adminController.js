import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "../models/User.js";
import Doctor from "../models/Doctor.js";
import Slot from "../models/Slot.js";
import Booking from "../models/Booking.js";
import LeaveRequest from "../models/LeaveRequest.js";
import { syncQueueCounter } from "../utils/queue.js";
import { createUserNotification } from "../services/notificationService.js";
import { emitToDoctor, emitToRole, emitToUser } from "../config/socket.js";
import { hasApprovedLeave } from "../utils/leave.js";
import { getClinicDate, isValidTimeZone } from "../utils/date.js";
import { HttpError, withTransaction } from "../utils/transaction.js";
import { isStrongPassword, isValidEmail } from "../utils/validation.js";
import { getPagination } from "../utils/pagination.js";

export const createDoctor = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      specialization,
      contactNumber,
      clinicName,
      timeZone,
    } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "A valid email address is required" });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({ success: false, message: "Password must be at least 12 characters and include upper/lowercase letters, a number and a symbol" });
    }

    if (
      !name ||
      !normalizedEmail ||
      !password ||
      !specialization ||
      !contactNumber ||
      !clinicName
    ) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    const doctorTimeZone = timeZone || "Asia/Kolkata";
    if (!isValidTimeZone(doctorTimeZone)) {
      return res.status(400).json({ success: false, message: "timeZone must be a valid IANA timezone, such as Asia/Kolkata" });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      role: "doctor",
    });

    const doctor = await Doctor.create({
      userId: user._id,
      name,
      specialization,
      contactNumber,
      clinicName,
      timeZone: doctorTimeZone,
    });

    return res.status(201).json({
      success: true,
      message: "Doctor created successfully",
      doctor,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const createAdmin = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "A valid email address is required" });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({ success: false, message: "Password must be at least 12 characters and include upper/lowercase letters, a number and a symbol" });
    }

    if (!name || !normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const admin = await User.create({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      role: "admin",
    });

    return res.status(201).json({
      success: true,
      message: "Admin created successfully",
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAllDoctors = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {};
    const [doctors, total] = await Promise.all([
      Doctor.find(filter)
      .populate("userId", "email isActive role")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
      Doctor.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      doctors,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getDoctorById = async (req, res) => {
  try {
    const doctor = await Doctor.findById(req.params.id)
      .populate("userId", "email isActive role");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found",
      });
    }

    return res.status(200).json({
      success: true,
      doctor,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const updateDoctor = async (req, res) => {
  try {
    const { name, email, specialization, contactNumber, clinicName, isAvailable, timeZone } = req.body;
    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
      return res.status(400).json({ success: false, message: "Name cannot be empty" });
    }
    if (email !== undefined && (typeof email !== "string" || !email.trim())) {
      return res.status(400).json({ success: false, message: "Email cannot be empty" });
    }
    if (timeZone !== undefined && (typeof timeZone !== "string" || !isValidTimeZone(timeZone))) {
      return res.status(400).json({ success: false, message: "timeZone must be a valid IANA timezone, such as Asia/Kolkata" });
    }

    const doctor = await withTransaction(async (session) => {
      const doctor = await Doctor.findById(req.params.id).session(session);
      if (!doctor) throw new HttpError(404, "Doctor not found");
      const user = await User.findById(doctor.userId).session(session);
      if (!user) throw new HttpError(404, "Doctor account not found");

      if (name !== undefined) {
        doctor.name = name.trim();
        user.name = name.trim();
      }
      if (email !== undefined) {
        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({
          email: normalizedEmail,
          _id: { $ne: user._id },
        }).session(session);
        if (existingUser) throw new HttpError(409, "Email already registered");
        user.email = normalizedEmail;
      }
      if (specialization !== undefined) doctor.specialization = specialization;
      if (contactNumber !== undefined) doctor.contactNumber = contactNumber;
      if (clinicName !== undefined) doctor.clinicName = clinicName;
      if (timeZone !== undefined) doctor.timeZone = timeZone;
      if (isAvailable !== undefined) doctor.isAvailable = isAvailable;

      await doctor.save({ session });
      await user.save({ session });
      return doctor;
    });

    return res.status(200).json({
      success: true,
      message: "Doctor updated successfully",
      doctor,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "Email already registered" });
    }
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const updateDoctorStatus = async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    const doctor = await Doctor.findById(req.params.id);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found",
      });
    }

    const user = await User.findByIdAndUpdate(
      doctor.userId,
      { isActive },
      { new: true }
    ).select("-password");

    return res.status(200).json({
      success: true,
      message: `Doctor account ${isActive ? "activated" : "deactivated"} successfully`,
      user,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const createSlot = async (req, res) => {
  try {
    const {
      doctorId,
      date,
      startTime,
      endTime,
      capacity,
    } = req.body;

    if (!doctorId || !date || !startTime || !endTime || !capacity) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: "Date must use YYYY-MM-DD format",
      });
    }

    if (startTime >= endTime) {
      return res.status(400).json({
        success: false,
        message: "End time must be after start time",
      });
    }

    if (!Number.isInteger(capacity) || capacity < 1) {
      return res.status(400).json({
        success: false,
        message: "Capacity must be a positive integer",
      });
    }

    const doctor = await Doctor.findById(doctorId);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found",
      });
    }

    if (await hasApprovedLeave(doctor._id, date)) {
      return res.status(409).json({ success: false, message: "Cannot create a slot during approved doctor leave" });
    }

    const overlappingSlot = await Slot.findOne({
      doctorId,
      date,
      isActive: true,
      startTime: { $lt: endTime },
      endTime: { $gt: startTime },
    });
    if (overlappingSlot) {
      return res.status(409).json({ success: false, message: "This slot overlaps another appointment slot" });
    }

    const slot = await Slot.create({
      doctorId,
      date,
      startTime,
      endTime,
      capacity,
    });
    const slotEvent = {
      doctorId: doctor._id.toString(),
      slotId: slot._id.toString(),
      date: slot.date,
      bookedCount: slot.bookedCount,
      capacity: slot.capacity,
      isActive: slot.isActive,
    };
    emitToDoctor(doctor._id, "slotUpdated", slotEvent);
    emitToRole("customer", "slotUpdated", slotEvent);
    emitToRole("admin", "slotUpdated", slotEvent);

    return res.status(201).json({
      success: true,
      message: "Slot created successfully",
      slot,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A slot with this doctor, date and start time already exists",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAllSlots = async (req, res) => {
  try {
    const { doctorId, date } = req.query;
    const { page, limit, skip } = getPagination(req.query);

    const filter = {};

    if (doctorId) filter.doctorId = doctorId;
    if (date) filter.date = date;

    const [slots, total] = await Promise.all([
      Slot.find(filter)
      .populate("doctorId", "name specialization clinicName")
      .sort({ date: 1, startTime: 1 })
      .skip(skip)
      .limit(limit),
      Slot.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      slots,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const updateSlot = async (req, res) => {
  try {
    const { startTime, endTime, capacity, isActive } = req.body;

    const slot = await Slot.findById(req.params.id);

    if (!slot) {
      return res.status(404).json({
        success: false,
        message: "Slot not found",
      });
    }

    const resultingActiveState = isActive === undefined ? slot.isActive : isActive;
    if (resultingActiveState && await hasApprovedLeave(slot.doctorId, slot.date)) {
      return res.status(409).json({ success: false, message: "Cannot activate a slot during approved doctor leave" });
    }

    if (startTime !== undefined) {
      slot.startTime = startTime;
    }

    if (endTime !== undefined) {
      slot.endTime = endTime;
    }

    if (capacity !== undefined) {
      if (!Number.isInteger(capacity) || capacity < slot.bookedCount) {
        return res.status(400).json({
          success: false,
          message: `Capacity cannot be less than current bookings (${slot.bookedCount})`,
        });
      }

      slot.capacity = capacity;
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "isActive must be true or false",
        });
      }

      slot.isActive = isActive;
    }

    if (
      slot.startTime &&
      slot.endTime &&
      slot.startTime >= slot.endTime
    ) {
      return res.status(400).json({
        success: false,
        message: "End time must be after start time",
      });
    }

    const overlappingSlot = await Slot.findOne({
      _id: { $ne: slot._id },
      doctorId: slot.doctorId,
      date: slot.date,
      isActive: true,
      startTime: { $lt: slot.endTime },
      endTime: { $gt: slot.startTime },
    });
    if (overlappingSlot) {
      return res.status(409).json({ success: false, message: "This slot overlaps another appointment slot" });
    }

    await slot.save();

    return res.status(200).json({
      success: true,
      message: "Slot updated successfully",
      slot,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const updateSlotStatus = async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false",
      });
    }

    if (isActive) {
      const slot = await Slot.findById(req.params.id).select("doctorId date");
      if (!slot) {
        return res.status(404).json({ success: false, message: "Slot not found" });
      }
      if (await hasApprovedLeave(slot.doctorId, slot.date)) {
        return res.status(409).json({ success: false, message: "Cannot activate a slot during approved doctor leave" });
      }
    }

    const slot = await Slot.findByIdAndUpdate(
      req.params.id,
      { isActive },
      { new: true, runValidators: true }
    );

    if (!slot) {
      return res.status(404).json({
        success: false,
        message: "Slot not found",
      });
    }
    const slotEvent = {
      doctorId: slot.doctorId.toString(),
      slotId: slot._id.toString(),
      date: slot.date,
      bookedCount: slot.bookedCount,
      capacity: slot.capacity,
      isActive: slot.isActive,
    };
    const doctor = await Doctor.findById(slot.doctorId).select("userId");
    if (doctor) emitToUser(doctor.userId, "slotUpdated", slotEvent);
    emitToRole("customer", "slotUpdated", slotEvent);
    emitToRole("admin", "slotUpdated", slotEvent);

    return res.status(200).json({
      success: true,
      message: `Slot ${isActive ? "activated" : "deactivated"} successfully`,
      slot,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAllBookings = async (req, res) => {
  try {
    const { doctorId, date, status } = req.query;
    const { page, limit, skip } = getPagination(req.query);

    const filter = {};

    if (doctorId) filter.doctorId = doctorId;
    if (date) filter.appointmentDate = date;
    if (status) filter.status = status;

    const [bookings, total] = await Promise.all([
      Booking.find(filter)
      .populate("customerId", "name email")
      .populate("doctorId", "name specialization clinicName")
      .populate("slotId", "startTime endTime")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
      Booking.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      bookings,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getBookingById = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id)
      .populate("customerId", "name email")
      .populate("doctorId", "name specialization clinicName")
      .populate("slotId", "date startTime endTime");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    return res.status(200).json({
      success: true,
      booking,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const cancelBookingByAdmin = async (req, res) => {
  try {
    const { booking, updatedSlot } = await withTransaction(async (session) => {
      const booking = await Booking.findOneAndUpdate(
        { _id: req.params.id, status: "confirmed" },
        { status: "cancelled" },
        { new: true, session }
      );
      if (!booking) throw new HttpError(404, "Confirmed booking not found");

      const updatedSlot = await Slot.findOneAndUpdate(
        { _id: booking.slotId, bookedCount: { $gt: 0 } },
        { $inc: { bookedCount: -1 } },
        { new: true, session }
      );
      if (!updatedSlot) throw new Error("Could not release appointment slot capacity");

      await syncQueueCounter(booking.doctorId, booking.appointmentDate, undefined, session);
      return { booking, updatedSlot };
    });

    const cancellationEvent = {
      bookingId: booking._id.toString(),
      doctorId: booking.doctorId.toString(),
      appointmentDate: booking.appointmentDate,
      tokenNumber: booking.tokenNumber,
      status: booking.status,
    };
    emitToUser(booking.customerId, "bookingCancelled", cancellationEvent);
    emitToDoctor(booking.doctorId, "bookingCancelled", cancellationEvent);
    emitToDoctor(booking.doctorId, "queueUpdated", { doctorId: booking.doctorId.toString(), date: booking.appointmentDate });
    emitToRole("customer", "queueUpdated", { doctorId: booking.doctorId.toString(), date: booking.appointmentDate });
    emitToRole("admin", "bookingCancelled", cancellationEvent);
    emitToRole("customer", "slotUpdated", {
      doctorId: booking.doctorId.toString(),
      slotId: booking.slotId.toString(),
      date: booking.appointmentDate,
      bookedCount: updatedSlot?.bookedCount,
      capacity: updatedSlot?.capacity,
      isActive: updatedSlot?.isActive,
    });

    const doctor = await Doctor.findById(booking.doctorId).select("userId");
    if (doctor) {
      await createUserNotification({
        userId: doctor.userId,
        title: "Appointment Cancelled",
        message: `Appointment token #${booking.tokenNumber} on ${booking.appointmentDate} was cancelled by the clinic.`,
        type: "cancellation",
      });
    }

    await createUserNotification({
      userId: booking.customerId,
      title: "Appointment Cancelled",
      message: `Your appointment on ${booking.appointmentDate} was cancelled by the clinic.`,
      type: "cancellation",
    });

    return res.status(200).json({
      success: true,
      message: "Booking cancelled successfully",
      booking,
    });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ success: false, message: error.message });
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const resetDoctorPassword = async (req, res) => {
  try {
    const { password } = req.body;

    if (!isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 12 characters and include upper/lowercase letters, a number and a symbol",
      });
    }

    const doctor = await Doctor.findById(req.params.id);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await User.findByIdAndUpdate(doctor.userId, {
      password: hashedPassword,
    });

    return res.status(200).json({
      success: true,
      message: "Doctor password reset successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAllLeaveRequests = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {};
    const [leaves, total] = await Promise.all([
      LeaveRequest.find(filter)
      .populate("doctorId", "name specialization clinicName")
      .populate("reviewedBy", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
      LeaveRequest.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      leaves,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const reviewLeaveRequest = async (req, res) => {
  try {
    const { status } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected",
      });
    }

    if (status === "rejected") {
      const leave = await LeaveRequest.findOneAndUpdate(
        { _id: req.params.id, status: "pending" },
        { status: "rejected", reviewedBy: req.user._id, reviewedAt: new Date() },
        { new: true, runValidators: true }
      );
      if (!leave) return res.status(404).json({ success: false, message: "Pending leave request not found" });

      const doctor = await Doctor.findById(leave.doctorId).select("userId");
      if (doctor) {
        await createUserNotification({
          userId: doctor.userId,
          title: "Leave Request Rejected",
          message: `Your leave request from ${leave.startDate} to ${leave.endDate} was rejected.`,
          type: "leave",
        });
        emitToUser(doctor.userId, "leaveStatusUpdated", { leaveId: leave._id.toString(), status: leave.status, startDate: leave.startDate, endDate: leave.endDate });
        emitToDoctor(leave.doctorId, "leaveStatusUpdated", { leaveId: leave._id.toString(), status: leave.status, startDate: leave.startDate, endDate: leave.endDate });
      }
      emitToRole("admin", "leaveStatusUpdated", { leaveId: leave._id.toString(), status: leave.status });

      return res.status(200).json({
        success: true,
        message: "Leave request rejected successfully",
        leave,
      });
    }

    const { leave, cancelledBookings, updatedSlots, affectedDates } = await withTransaction(async (session) => {
      const leave = await LeaveRequest.findOne({ _id: req.params.id, status: "pending" }).session(session);
      if (!leave) throw new HttpError(404, "Pending leave request not found");

      leave.status = "approved";
      leave.reviewedBy = req.user._id;
      leave.reviewedAt = new Date();
      await leave.save({ session });

      const slots = await Slot.find({
        doctorId: leave.doctorId,
        date: { $gte: leave.startDate, $lte: leave.endDate },
      }).session(session);
      const bookings = await Booking.find({
        doctorId: leave.doctorId,
        appointmentDate: { $gte: leave.startDate, $lte: leave.endDate },
        status: "confirmed",
      }).session(session);

      const cancelledBookings = [];
      for (const booking of bookings) {
        const cancelled = await Booking.findOneAndUpdate(
          { _id: booking._id, status: "confirmed" },
          { status: "cancelled" },
          { new: true, session }
        );
        if (!cancelled) continue;

        const releasedSlot = await Slot.findOneAndUpdate(
          { _id: booking.slotId, bookedCount: { $gt: 0 } },
          { $inc: { bookedCount: -1 } },
          { new: true, session }
        );
        if (!releasedSlot) throw new Error(`Could not release slot capacity for booking ${booking._id}`);
        cancelledBookings.push(cancelled);
      }

      const affectedDates = [...new Set(bookings.map((booking) => booking.appointmentDate))];
      for (const date of affectedDates) {
        await syncQueueCounter(leave.doctorId, date, undefined, session);
      }

      const slotIds = slots.map((slot) => slot._id);
      await Slot.updateMany({ _id: { $in: slotIds } }, { $set: { isActive: false } }, { session });
      const updatedSlots = await Slot.find({ _id: { $in: slotIds } }).session(session);
      return { leave, cancelledBookings, updatedSlots, affectedDates };
    });

    for (const cancelled of cancelledBookings) {
      await createUserNotification({
        userId: cancelled.customerId,
        title: "Appointment Cancelled",
        message: `Your appointment on ${cancelled.appointmentDate} has been cancelled because the doctor is on leave. Please book another available slot.`,
        type: "leave",
      });
      const cancellationEvent = {
        bookingId: cancelled._id.toString(),
        doctorId: leave.doctorId.toString(),
        appointmentDate: cancelled.appointmentDate,
        tokenNumber: cancelled.tokenNumber,
        status: cancelled.status,
      };
      emitToUser(cancelled.customerId, "bookingCancelled", cancellationEvent);
      emitToDoctor(leave.doctorId, "bookingCancelled", cancellationEvent);
      emitToRole("admin", "bookingCancelled", cancellationEvent);
      emitToRole("customer", "bookingCancelled", cancellationEvent);
      emitToRole("customer", "queueUpdated", { doctorId: leave.doctorId.toString(), date: cancelled.appointmentDate });
    }

    for (const date of affectedDates) {
      emitToDoctor(leave.doctorId, "queueUpdated", { doctorId: leave.doctorId.toString(), date });
      emitToRole("customer", "queueUpdated", { doctorId: leave.doctorId.toString(), date });
    }

    updatedSlots.forEach((slot) => {
      const slotEvent = {
        doctorId: leave.doctorId.toString(),
        slotId: slot._id.toString(),
        date: slot.date,
        bookedCount: slot.bookedCount,
        capacity: slot.capacity,
        isActive: false,
      };
      emitToRole("customer", "slotUpdated", slotEvent);
      emitToRole("admin", "slotUpdated", slotEvent);
      emitToDoctor(leave.doctorId, "slotUpdated", slotEvent);
    });

    const doctor = await Doctor.findById(leave.doctorId).select("userId");
    if (doctor) {
      await createUserNotification({
        userId: doctor.userId,
        title: "Leave Request Approved",
        message: `Your leave request from ${leave.startDate} to ${leave.endDate} was approved.`,
        type: "leave",
      });
      emitToUser(doctor.userId, "leaveStatusUpdated", { leaveId: leave._id.toString(), status: leave.status, startDate: leave.startDate, endDate: leave.endDate });
    }
    emitToRole("admin", "leaveStatusUpdated", { leaveId: leave._id.toString(), status: leave.status });

    return res.status(200).json({
      success: true,
      message: "Leave approved successfully",
      cancelledAppointments: cancelledBookings.length,
      leave,
    });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ success: false, message: error.message });
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAdminDashboard = async (req, res) => {
  try {
    const doctors = await Doctor.find().select("_id timeZone");
    const todayFilters = doctors.map((doctor) => ({
      doctorId: doctor._id,
      appointmentDate: getClinicDate(new Date(), doctor.timeZone),
    }));
    const todayBookings = todayFilters.length
      ? await Booking.countDocuments({ $or: todayFilters })
      : 0;

    const [
      totalCustomers,
      totalDoctors,
      totalBookings,
      pendingLeaves,
      confirmedBookings,
      cancelledBookings,
    ] = await Promise.all([
      User.countDocuments({ role: "customer" }),
      Doctor.countDocuments(),
      Booking.countDocuments(),
      LeaveRequest.countDocuments({ status: "pending" }),
      Booking.countDocuments({ status: "confirmed" }),
      Booking.countDocuments({ status: "cancelled" }),
    ]);

    return res.status(200).json({
      success: true,
      dashboard: {
        totalCustomers,
        totalDoctors,
        totalBookings,
        todayBookings,
        pendingLeaves,
        confirmedBookings,
        cancelledBookings,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
