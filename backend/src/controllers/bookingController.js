import mongoose from "mongoose";
import Booking from "../models/Booking.js";
import Doctor from "../models/Doctor.js";
import Slot from "../models/Slot.js";
import User from "../models/User.js";
import QueueCounter from "../models/QueueCounter.js";
import Notification from "../models/Notification.js";
import { syncQueueCounter } from "../utils/queue.js";
import { createRoleNotifications, createUserNotification } from "../services/notificationService.js";
import { emitToDoctor, emitToRole, emitToUser } from "../config/socket.js";
import { hasApprovedLeave } from "../utils/leave.js";
import { getClinicDate, getClinicTime } from "../utils/date.js";
import { HttpError, withTransaction } from "../utils/transaction.js";
import { getPagination } from "../utils/pagination.js";

export const createBooking = async (req, res) => {
  try {
    const { slotId } = req.body;
    const routeDoctorId = req.params?.id;
    const doctorId = routeDoctorId || req.body.doctorId;
    let customerId = req.user._id;

    if (req.user.role === "admin") {
      const customerEmail = typeof req.body.customerEmail === "string"
        ? req.body.customerEmail.trim().toLowerCase()
        : "";
      if (!customerEmail) {
        return res.status(400).json({ success: false, message: "A registered customer's email is required" });
      }

      const customer = await User.findOne({
        email: customerEmail,
        role: "customer",
        isActive: true,
      }).select("_id name");
      if (!customer) {
        return res.status(404).json({ success: false, message: "No active registered customer was found with that email" });
      }
      if (
        typeof req.body.patientName === "string" &&
        req.body.patientName.trim().toLowerCase() !== customer.name.toLowerCase()
      ) {
        return res.status(400).json({ success: false, message: "Patient name does not match the registered account" });
      }
      customerId = customer._id;
    }

    if (routeDoctorId && req.body.doctorId && String(routeDoctorId).toLowerCase() !== String(req.body.doctorId).toLowerCase()) {
      return res.status(400).json({ success: false, message: "doctorId in the URL and request body must match" });
    }

    if (
      !mongoose.Types.ObjectId.isValid(doctorId) ||
      !mongoose.Types.ObjectId.isValid(slotId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctorId or slotId",
      });
    }

    const { booking, doctor, slot } = await withTransaction(async (session) => {
      const customer = await User.findOne({
        _id: customerId,
        role: "customer",
        isActive: true,
      }).session(session);
      if (!customer) throw new HttpError(404, "Customer account is unavailable");

      const doctor = await Doctor.findOne({ _id: doctorId, isAvailable: true }).session(session);
      if (!doctor) throw new HttpError(404, "Doctor not found or unavailable");

      const doctorUser = await User.findOne({ _id: doctor.userId, role: "doctor", isActive: true }).session(session);
      if (!doctorUser) throw new HttpError(404, "Doctor account is inactive");

      const existingBooking = await Booking.exists({ customerId, slotId, status: "confirmed" }).session(session);
      if (existingBooking) throw new HttpError(409, "You already have a confirmed appointment for this slot");

      const slot = await Slot.findOneAndUpdate(
        {
          _id: slotId,
          doctorId,
          isActive: true,
          date: { $gte: getClinicDate(new Date(), doctor.timeZone) },
          $or: [
            { date: { $gt: getClinicDate(new Date(), doctor.timeZone) } },
            { date: getClinicDate(new Date(), doctor.timeZone), startTime: { $gt: getClinicTime(new Date(), doctor.timeZone) } },
          ],
          $expr: { $lt: ["$bookedCount", "$capacity"] },
        },
        { $inc: { bookedCount: 1 } },
        { new: true, session }
      );
      if (!slot) throw new HttpError(400, "Slot unavailable or fully booked");
      if (await hasApprovedLeave(doctor._id, slot.date, session)) {
        throw new HttpError(409, "This doctor is on approved leave for the selected date");
      }

      const counter = await QueueCounter.findOneAndUpdate(
        { doctorId, date: slot.date },
        { $inc: { lastTokenNumber: 1 }, $setOnInsert: { currentTokenNumber: 1 } },
        { new: true, upsert: true, setDefaultsOnInsert: false, session }
      );
      const booking = new Booking({
        customerId,
        doctorId,
        slotId,
        appointmentDate: slot.date,
        tokenNumber: counter.lastTokenNumber,
        status: "confirmed",
      });
      await booking.save({ session });
      return { booking, doctor, slot };
    });

    const bookingEvent = {
      bookingId: booking._id.toString(),
      doctorId: doctor._id.toString(),
      appointmentDate: booking.appointmentDate,
      tokenNumber: booking.tokenNumber,
      status: booking.status,
    };
    emitToDoctor(doctor._id, "bookingCreated", bookingEvent);
    emitToDoctor(doctor._id, "queueUpdated", {
      doctorId: doctor._id.toString(),
      date: booking.appointmentDate,
    });
    emitToRole("customer", "queueUpdated", { doctorId: doctor._id.toString(), date: booking.appointmentDate });
    emitToRole("admin", "bookingCreated", bookingEvent);
    emitToRole("customer", "slotUpdated", {
      doctorId: doctor._id.toString(),
      slotId: slot._id.toString(),
      date: slot.date,
      bookedCount: slot.bookedCount,
      capacity: slot.capacity,
      isActive: slot.isActive,
    });
    emitToUser(customerId, "bookingUpdated", bookingEvent);

    try {
      await createUserNotification({
        userId: customerId,
        title: "Appointment Confirmed",
        message: `Your appointment is confirmed. Token number: ${booking.tokenNumber}.`,
        type: "booking",
      });
      await createUserNotification({
        userId: doctor.userId,
        title: "New Appointment",
        message: `A new appointment was booked for ${booking.appointmentDate}, token #${booking.tokenNumber}.`,
        type: "booking",
      });
      await createRoleNotifications({
        role: "admin",
        title: "New Appointment",
        message: `A new appointment was booked for ${booking.appointmentDate}.`,
        type: "booking",
      });
    } catch (notificationError) {
      // A notification failure must not undo a confirmed booking or its slot.
      console.error("Appointment notification could not be saved:", notificationError.message);
    }

    return res.status(201).json({
      success: true,
      message: "Appointment booked successfully",
      booking,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You already have a confirmed appointment for this slot",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyBookings = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {
      customerId: req.user._id,
    };
    const [bookings, total] = await Promise.all([
      Booking.find(filter)
      .populate("doctorId", "name specialization clinicName timeZone")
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
    const booking = await Booking.findOne({
      _id: req.params.id,
      customerId: req.user._id,
    })
      .populate("doctorId", "name specialization clinicName contactNumber timeZone")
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

export const cancelBooking = async (req, res) => {
  try {
    const { booking, updatedSlot } = await withTransaction(async (session) => {
      const booking = await Booking.findOneAndUpdate(
        { _id: req.params.id, customerId: req.user._id, status: "confirmed" },
        { status: "cancelled" },
        { new: true, session }
      );
      if (!booking) throw new HttpError(404, "Booking not found or already cancelled");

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
    emitToUser(req.user._id, "bookingCancelled", cancellationEvent);
    emitToDoctor(booking.doctorId, "bookingCancelled", cancellationEvent);
    emitToDoctor(booking.doctorId, "queueUpdated", {
      doctorId: booking.doctorId.toString(),
      date: booking.appointmentDate,
    });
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
        message: `Appointment token #${booking.tokenNumber} on ${booking.appointmentDate} was cancelled.`,
        type: "cancellation",
      });
    }
    await createRoleNotifications({
      role: "admin",
      title: "Appointment Cancelled",
      message: `An appointment on ${booking.appointmentDate} was cancelled by a customer.`,
      type: "cancellation",
    });

    await createUserNotification({
      userId: req.user._id,
      title: "Appointment Cancelled",
      message: `Your appointment on ${booking.appointmentDate} was cancelled.`,
      type: "cancellation",
    });

    return res.status(200).json({
      success: true,
      message: "Appointment cancelled successfully",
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

export const getMyNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find({
      userId: req.user._id,
    }).sort({ createdAt: -1 });

    const unreadCount = await Notification.countDocuments({
      userId: req.user._id,
      isRead: false,
    });

    return res.status(200).json({
      success: true,
      unreadCount,
      count: notifications.length,
      notifications,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const markNotificationAsRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      {
        _id: req.params.id,
        userId: req.user._id,
      },
      {
        isRead: true,
      },
      {
        new: true,
      }
    );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    emitToUser(req.user._id, "notificationUpdated", notification.toObject());

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
      notification,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const rescheduleBooking = async (req, res) => {
  try {
    const { slotId } = req.body;

    if (!slotId || !mongoose.Types.ObjectId.isValid(slotId)) {
      return res.status(400).json({
        success: false,
        message: "Valid slotId is required",
      });
    }

    const { booking, oldSlot, newSlot, oldAppointmentDate } = await withTransaction(async (session) => {
      const booking = await Booking.findOne({
        _id: req.params.id,
        customerId: req.user._id,
        status: "confirmed",
      }).session(session);
      if (!booking) throw new HttpError(404, "Confirmed booking not found");
      const doctor = await Doctor.findById(booking.doctorId).select("timeZone").session(session);
      if (!doctor) throw new HttpError(404, "Doctor profile not found");

      const oldAppointmentDate = booking.appointmentDate;
      if (booking.slotId.toString() === slotId) throw new HttpError(400, "You are already booked in this slot");

      const duplicateBooking = await Booking.exists({
        _id: { $ne: booking._id },
        customerId: req.user._id,
        slotId,
        status: "confirmed",
      }).session(session);
      if (duplicateBooking) throw new HttpError(409, "You already have a confirmed appointment for this slot");

      const newSlot = await Slot.findOneAndUpdate(
        {
          _id: slotId,
          isActive: true,
          date: { $gte: getClinicDate(new Date(), doctor.timeZone) },
          $or: [
            { date: { $gt: getClinicDate(new Date(), doctor.timeZone) } },
            { date: getClinicDate(new Date(), doctor.timeZone), startTime: { $gt: getClinicTime(new Date(), doctor.timeZone) } },
          ],
          $expr: { $lt: ["$bookedCount", "$capacity"] },
        },
        { $inc: { bookedCount: 1 } },
        { new: true, session }
      );
      if (!newSlot) throw new HttpError(400, "New slot is unavailable or fully booked");
      if (newSlot.doctorId.toString() !== booking.doctorId.toString()) {
        throw new HttpError(400, "You can only reschedule with the same doctor");
      }
      if (await hasApprovedLeave(booking.doctorId, newSlot.date, session)) {
        throw new HttpError(409, "This doctor is on approved leave for the selected date");
      }

      const oldSlot = await Slot.findOneAndUpdate(
        { _id: booking.slotId, bookedCount: { $gt: 0 } },
        { $inc: { bookedCount: -1 } },
        { new: true, session }
      );
      if (!oldSlot) throw new HttpError(500, "Could not release the previous slot");

      const counter = await QueueCounter.findOneAndUpdate(
        { doctorId: booking.doctorId, date: newSlot.date },
        { $inc: { lastTokenNumber: 1 }, $setOnInsert: { currentTokenNumber: 1 } },
        { new: true, upsert: true, session }
      );

      booking.slotId = newSlot._id;
      booking.appointmentDate = newSlot.date;
      booking.tokenNumber = counter.lastTokenNumber;
      await booking.save({ session });
      await syncQueueCounter(booking.doctorId, oldAppointmentDate, undefined, session);
      await syncQueueCounter(booking.doctorId, newSlot.date, undefined, session);
      return { booking, oldSlot, newSlot, oldAppointmentDate };
    });

    const rescheduleEvent = {
      bookingId: booking._id.toString(),
      doctorId: booking.doctorId.toString(),
      appointmentDate: booking.appointmentDate,
      previousAppointmentDate: oldAppointmentDate,
      tokenNumber: booking.tokenNumber,
      status: booking.status,
    };
    emitToUser(req.user._id, "bookingUpdated", rescheduleEvent);
    emitToDoctor(booking.doctorId, "bookingRescheduled", rescheduleEvent);
    emitToDoctor(booking.doctorId, "queueUpdated", { doctorId: booking.doctorId.toString(), date: oldAppointmentDate });
    emitToDoctor(booking.doctorId, "queueUpdated", { doctorId: booking.doctorId.toString(), date: newSlot.date });
    emitToRole("customer", "queueUpdated", { doctorId: booking.doctorId.toString(), date: oldAppointmentDate });
    emitToRole("customer", "queueUpdated", { doctorId: booking.doctorId.toString(), date: newSlot.date });
    emitToRole("admin", "bookingUpdated", rescheduleEvent);
    emitToRole("customer", "slotUpdated", {
      doctorId: booking.doctorId.toString(),
      slotId: oldSlot._id.toString(),
      date: oldAppointmentDate,
      bookedCount: oldSlot.bookedCount,
    });
    emitToRole("customer", "slotUpdated", {
      doctorId: booking.doctorId.toString(),
      slotId: newSlot._id.toString(),
      date: newSlot.date,
      bookedCount: newSlot.bookedCount,
      capacity: newSlot.capacity,
    });

    const doctor = await Doctor.findById(booking.doctorId).select("userId");
    if (doctor) {
      await createUserNotification({
        userId: doctor.userId,
        title: "Appointment Rescheduled",
        message: `Appointment token #${booking.tokenNumber} was moved to ${newSlot.date}.`,
        type: "booking",
      });
    }
    await createRoleNotifications({
      role: "admin",
      title: "Appointment Rescheduled",
      message: `An appointment was moved to ${newSlot.date}.`,
      type: "booking",
    });

    await createUserNotification({
      userId: req.user._id,
      title: "Appointment Rescheduled",
      message: `Your appointment has been moved to ${newSlot.date}. Your new queue token is ${booking.tokenNumber}.`,
      type: "booking",
    });

    return res.status(200).json({
      success: true,
      message: "Appointment rescheduled successfully",
      booking,
    });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ success: false, message: error.message });
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You already have a confirmed appointment for this slot",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyQueueStatus = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const booking = await Booking.findOne({
      _id: req.params.id,
      customerId: req.user._id,
    }).populate("doctorId", "name specialization clinicName timeZone");

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const counter = await syncQueueCounter(
      booking.doctorId._id,
      booking.appointmentDate
    );

    if (!counter) {
      return res.status(404).json({
        success: false,
        message: "Queue information not found",
      });
    }

    let peopleAhead = 0;

    if (booking.status === "confirmed") {
      peopleAhead = await Booking.countDocuments({
        doctorId: booking.doctorId._id,
        appointmentDate: booking.appointmentDate,
        status: "confirmed",
        tokenNumber: {
          $gte: counter.currentTokenNumber,
          $lt: booking.tokenNumber,
        },
      });
    }

    const today = getClinicDate(new Date(), booking.doctorId.timeZone);
    const isFutureAppointment = booking.appointmentDate > today;
    let queueState = booking.status;

    if (booking.status === "confirmed") {
      if (isFutureAppointment) {
        queueState = "scheduled";
      } else if (booking.appointmentDate < today) {
        queueState = "past";
      } else if (booking.tokenNumber === counter.currentTokenNumber) {
        queueState = "your_turn";
      } else if (booking.tokenNumber < counter.currentTokenNumber) {
        queueState = "turn_passed";
      } else {
        queueState = "waiting";
      }
    }

    return res.status(200).json({
      success: true,
      queue: {
        bookingId: booking._id,
        doctor: booking.doctorId,
        appointmentDate: booking.appointmentDate,
        appointmentStatus: booking.status,
        queueState,
        tokenNumber: booking.tokenNumber,
        currentTokenNumber: counter.currentTokenNumber,
        peopleAhead,
        isFutureAppointment,
        isYourTurn: queueState === "your_turn",
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

