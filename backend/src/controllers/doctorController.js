import Doctor from "../models/Doctor.js";
import User from "../models/User.js";
import Slot from "../models/Slot.js";
import Booking from "../models/Booking.js";
import LeaveRequest from "../models/LeaveRequest.js";
import { syncQueueCounter } from "../utils/queue.js";
import { createRoleNotifications, createUserNotification } from "../services/notificationService.js";
import { emitToDoctor, emitToRole, emitToUser } from "../config/socket.js";
import { hasApprovedLeave } from "../utils/leave.js";
import { getClinicDate, isSlotBookable, isValidTimeZone } from "../utils/date.js";
import { HttpError, withTransaction } from "../utils/transaction.js";
import { getPagination } from "../utils/pagination.js";

export const getAllAvailableDoctors = async (req, res) => {
  try {
    const activeDoctorUsers = await User.find({
      role: "doctor",
      isActive: true,
    }).select("_id");

    const activeUserIds = activeDoctorUsers.map((user) => user._id);

    const doctors = await Doctor.find({
      isAvailable: true,
      userId: { $in: activeUserIds },
    })
      .select("name specialization clinicName contactNumber timeZone")
      .sort({ name: 1 });

    return res.status(200).json({
      success: true,
      count: doctors.length,
      doctors,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getDoctorDetails = async (req, res) => {
  try {
    const doctor = await Doctor.findById(req.params.id)
      .select("name specialization clinicName contactNumber isAvailable userId timeZone");

    if (!doctor || !doctor.isAvailable) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found or unavailable",
      });
    }

    const user = await User.findOne({
      _id: doctor.userId,
      role: "doctor",
      isActive: true,
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found or unavailable",
      });
    }

    return res.status(200).json({
      success: true,
      doctor: {
        _id: doctor._id,
        name: doctor.name,
        specialization: doctor.specialization,
        clinicName: doctor.clinicName,
        contactNumber: doctor.contactNumber,
        timeZone: doctor.timeZone,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getDoctorSlots = async (req, res) => {
  try {
    const { date } = req.query;

    const doctor = await Doctor.findById(req.params.id);

    if (!doctor || !doctor.isAvailable) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found or unavailable",
      });
    }

    const user = await User.findOne({
      _id: doctor.userId,
      role: "doctor",
      isActive: true,
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found or unavailable",
      });
    }

    const filter = {
      doctorId: doctor._id,
      isActive: true,
      $expr: { $lt: ["$bookedCount", "$capacity"] },
    };

    if (date) {
      filter.date = date;
    } else {
      filter.date = { $gte: getClinicDate(new Date(), doctor.timeZone) };
    }

    const foundSlots = await Slot.find(filter)
      .select("date startTime endTime capacity bookedCount")
      .sort({ date: 1, startTime: 1 });
    const slots = foundSlots.filter((slot) => isSlotBookable(slot.date, slot.startTime, new Date(), doctor.timeZone));

    if (slots.length) {
      const [firstSlot, lastSlot] = [slots[0], slots[slots.length - 1]];
      const approvedLeaves = await LeaveRequest.find({
        doctorId: doctor._id,
        status: "approved",
        startDate: { $lte: lastSlot.date },
        endDate: { $gte: firstSlot.date },
      }).select("startDate endDate");
      const visibleSlots = slots.filter((slot) => !approvedLeaves.some(
        (leave) => leave.startDate <= slot.date && leave.endDate >= slot.date
      ));
      return res.status(200).json({ success: true, count: visibleSlots.length, slots: visibleSlots });
    }

    return res.status(200).json({
      success: true,
      count: slots.length,
      slots,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyDoctorProfile = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user._id,
    }).select("-__v");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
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

export const getMySlots = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user._id });
    if (!doctor) return res.status(404).json({ success: false, message: "Doctor profile not found" });

    const slots = await Slot.find({ doctorId: doctor._id }).sort({ date: 1, startTime: 1 });
    return res.status(200).json({ success: true, count: slots.length, slots });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const createMySlot = async (req, res) => {
  try {
    const { date, startTime, endTime, capacity } = req.body;
    if (!date || !startTime || !endTime || capacity === undefined) {
      return res.status(400).json({ success: false, message: "Date, start time, end time and capacity are required" });
    }
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      return res.status(400).json({ success: false, message: "Choose a valid calendar date" });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || startTime >= endTime) {
      return res.status(400).json({ success: false, message: "End time must be after a valid start time" });
    }
    if (!Number.isInteger(capacity) || capacity < 1) {
      return res.status(400).json({ success: false, message: "Capacity must be a positive whole number" });
    }

    const doctor = await Doctor.findOne({ userId: req.user._id });
    if (!doctor) return res.status(404).json({ success: false, message: "Doctor profile not found" });
    if (date < getClinicDate(new Date(), doctor.timeZone)) {
      return res.status(400).json({ success: false, message: "Choose a date from today onwards in your clinic timezone" });
    }
    if (await hasApprovedLeave(doctor._id, date)) {
      return res.status(409).json({ success: false, message: "You cannot create a slot during approved leave" });
    }
    const overlappingSlot = await Slot.findOne({
      doctorId: doctor._id,
      date,
      isActive: true,
      startTime: { $lt: endTime },
      endTime: { $gt: startTime },
    });
    if (overlappingSlot) {
      return res.status(409).json({ success: false, message: "This slot overlaps another appointment slot" });
    }
    const slot = await Slot.create({ doctorId: doctor._id, date, startTime, endTime, capacity });
    if (await hasApprovedLeave(doctor._id, date)) {
      await Slot.updateOne({ _id: slot._id }, { $set: { isActive: false } });
      return res.status(409).json({ success: false, message: "A leave request was approved for this date; the slot was not activated" });
    }
    const slotEvent = { doctorId: doctor._id.toString(), slotId: slot._id.toString(), date, bookedCount: slot.bookedCount, capacity: slot.capacity, isActive: slot.isActive };
    emitToDoctor(doctor._id, "slotUpdated", slotEvent);
    emitToRole("customer", "slotUpdated", slotEvent);
    emitToRole("admin", "slotUpdated", slotEvent);
    return res.status(201).json({ success: true, message: "Appointment slot created successfully", slot });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A slot with this start time already exists on that date" });
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const updateMySlot = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user._id });
    if (!doctor) return res.status(404).json({ success: false, message: "Doctor profile not found" });

    const slot = await Slot.findOne({ _id: req.params.id, doctorId: doctor._id });
    if (!slot) return res.status(404).json({ success: false, message: "Appointment slot not found" });
    const { startTime, endTime, capacity, isActive } = req.body;

    const resultingActiveState = isActive === undefined ? slot.isActive : isActive;
    if (resultingActiveState && await hasApprovedLeave(doctor._id, slot.date)) {
      return res.status(409).json({ success: false, message: "You cannot activate a slot during approved leave" });
    }

    if (startTime !== undefined) slot.startTime = startTime;
    if (endTime !== undefined) slot.endTime = endTime;
    if (capacity !== undefined) {
      if (!Number.isInteger(capacity) || capacity < slot.bookedCount || capacity < 1) {
        return res.status(400).json({ success: false, message: `Capacity cannot be less than current bookings (${slot.bookedCount})` });
      }
      slot.capacity = capacity;
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") return res.status(400).json({ success: false, message: "isActive must be true or false" });
      slot.isActive = isActive;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.endTime) || slot.startTime >= slot.endTime) {
      return res.status(400).json({ success: false, message: "End time must be after a valid start time" });
    }
    const overlappingSlot = await Slot.findOne({
      _id: { $ne: slot._id },
      doctorId: doctor._id,
      date: slot.date,
      isActive: true,
      startTime: { $lt: slot.endTime },
      endTime: { $gt: slot.startTime },
    });
    if (overlappingSlot) {
      return res.status(409).json({ success: false, message: "This slot overlaps another appointment slot" });
    }
    await slot.save();
    if (slot.isActive && await hasApprovedLeave(doctor._id, slot.date)) {
      slot.isActive = false;
      await slot.save();
      return res.status(409).json({ success: false, message: "A leave request was approved for this date; the slot remains inactive" });
    }
    const slotEvent = { doctorId: doctor._id.toString(), slotId: slot._id.toString(), date: slot.date, bookedCount: slot.bookedCount, capacity: slot.capacity, isActive: slot.isActive };
    emitToDoctor(doctor._id, "slotUpdated", slotEvent);
    emitToRole("customer", "slotUpdated", slotEvent);
    emitToRole("admin", "slotUpdated", slotEvent);
    return res.status(200).json({ success: true, message: "Appointment slot updated successfully", slot });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A slot with this start time already exists on that date" });
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getMyAppointments = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user._id,
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    const { page, limit, skip } = getPagination(req.query);
    const filter = {
      doctorId: doctor._id,
    };
    const [bookings, total] = await Promise.all([
      Booking.find(filter)
      .populate("customerId", "name email")
      .populate("slotId", "startTime endTime")
      .sort({ appointmentDate: 1, tokenNumber: 1 })
      .skip(skip)
      .limit(limit),
      Booking.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      appointments: bookings,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const updateAppointmentStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!["completed", "no_show"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be completed or no_show",
      });
    }

    const doctor = await Doctor.findOne({
      userId: req.user._id,
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    const { booking, updatedBooking, counter, updatedCounter } = await withTransaction(async (session) => {
      const booking = await Booking.findOne({
        _id: req.params.id,
        doctorId: doctor._id,
        status: "confirmed",
      }).session(session);
      if (!booking) throw new HttpError(404, "Confirmed appointment not found");
      if (booking.appointmentDate > getClinicDate(new Date(), doctor.timeZone)) {
        throw new HttpError(400, "This appointment has not reached its date yet");
      }

      const counter = await syncQueueCounter(doctor._id, booking.appointmentDate, undefined, session);
      if (!counter || counter.currentTokenNumber !== booking.tokenNumber) {
        throw new HttpError(400, "This appointment is not the current queue turn");
      }

      const updatedBooking = await Booking.findOneAndUpdate(
        { _id: booking._id, status: "confirmed" },
        { status },
        { new: true, session }
      );
      if (!updatedBooking) throw new HttpError(409, "Appointment status was already changed");

      const updatedCounter = await syncQueueCounter(
        doctor._id,
        booking.appointmentDate,
        booking.tokenNumber + 1,
        session
      );
      return { booking, updatedBooking, counter, updatedCounter };
    });

    const customer = await User.findById(updatedBooking.customerId).select("_id");
    if (customer) {
      await createUserNotification({
        userId: customer._id,
        title: status === "completed" ? "Visit Completed" : "Marked as No-show",
        message: `Your appointment on ${updatedBooking.appointmentDate} was marked ${status === "completed" ? "completed" : "no-show"}.`,
        type: "general",
      });
    }

    const statusEvent = {
      bookingId: updatedBooking._id.toString(),
      doctorId: doctor._id.toString(),
      appointmentDate: updatedBooking.appointmentDate,
      tokenNumber: updatedBooking.tokenNumber,
      status: updatedBooking.status,
      currentTokenNumber: updatedCounter?.currentTokenNumber ?? counter.currentTokenNumber,
    };
    if (customer) emitToUser(customer._id, "bookingStatusUpdated", statusEvent);
    emitToDoctor(doctor._id, "bookingStatusUpdated", statusEvent);
    emitToDoctor(doctor._id, "queueUpdated", { doctorId: doctor._id.toString(), date: booking.appointmentDate });
    emitToRole("customer", "queueUpdated", { doctorId: doctor._id.toString(), date: booking.appointmentDate });
    emitToRole("admin", "bookingStatusUpdated", statusEvent);
    await createRoleNotifications({
      role: "admin",
      title: status === "completed" ? "Visit Completed" : "Appointment Marked No-show",
      message: `An appointment on ${updatedBooking.appointmentDate} was marked ${status === "completed" ? "completed" : "no-show"}.`,
      type: "general",
    });

    return res.status(200).json({
      success: true,
      message: "Appointment updated and queue advanced",
      booking: updatedBooking,
      currentTokenNumber: updatedCounter?.currentTokenNumber ?? counter.currentTokenNumber,
    });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ success: false, message: error.message });
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyQueue = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user._id,
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    const date = req.query.date || getClinicDate(new Date(), doctor.timeZone);

    const [queue, counter] = await Promise.all([
      Booking.find({
        doctorId: doctor._id,
        appointmentDate: date,
        status: "confirmed",
      })
        .populate("customerId", "name email")
        .populate("slotId", "startTime endTime")
        .sort({ tokenNumber: 1 }),

      syncQueueCounter(doctor._id, date),
    ]);

    return res.status(200).json({
      success: true,
      date,
      currentTokenNumber: counter?.currentTokenNumber || 1,
      totalWaiting: queue.length,
      queue,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const requestLeave = async (req, res) => {
  try {
    const { startDate, endDate, reason } = req.body;

    if (!startDate || !endDate || !reason) {
      return res.status(400).json({
        success: false,
        message: "Start date, end date and reason are required",
      });
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      startDate > endDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid leave dates",
      });
    }
    if (startDate < getClinicDate(new Date(), doctor?.timeZone)) {
      return res.status(400).json({ success: false, message: "Leave dates cannot be in the past" });
    }

    const doctor = await Doctor.findOne({
      userId: req.user._id,
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    const overlappingLeave = await LeaveRequest.findOne({
      doctorId: doctor._id,
      status: { $in: ["pending", "approved"] },
      startDate: { $lte: endDate },
      endDate: { $gte: startDate },
    });
    if (overlappingLeave) {
      return res.status(409).json({ success: false, message: "You already have a pending or approved leave request for these dates" });
    }

    const leave = await LeaveRequest.create({
      doctorId: doctor._id,
      startDate,
      endDate,
      reason,
    });

    await createRoleNotifications({
      role: "admin",
      title: "Doctor Leave Request",
      message: `A doctor submitted a leave request from ${startDate} to ${endDate}.`,
      type: "leave",
    });
    emitToUser(req.user._id, "leaveStatusUpdated", { leaveId: leave._id.toString(), status: leave.status, startDate, endDate });
    emitToRole("admin", "leaveRequested", { leaveId: leave._id.toString(), doctorId: doctor._id.toString(), startDate, endDate, status: leave.status });

    return res.status(201).json({
      success: true,
      message: "Leave request submitted successfully",
      leave,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyLeaveRequests = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({
      userId: req.user._id,
    });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    const leaves = await LeaveRequest.find({
      doctorId: doctor._id,
    })
      .populate("reviewedBy", "name email")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: leaves.length,
      leaves,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getDoctorDashboard = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user._id });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    const today = getClinicDate(new Date(), doctor.timeZone);

    const [
      totalAppointments,
      todayAppointments,
      upcomingAppointments,
      completedAppointments,
      cancelledAppointments,
      pendingLeaves,
    ] = await Promise.all([
      Booking.countDocuments({ doctorId: doctor._id }),
      Booking.countDocuments({
        doctorId: doctor._id,
        appointmentDate: today,
      }),
      Booking.countDocuments({
        doctorId: doctor._id,
        appointmentDate: { $gt: today },
        status: "confirmed",
      }),
      Booking.countDocuments({
        doctorId: doctor._id,
        status: "completed",
      }),
      Booking.countDocuments({
        doctorId: doctor._id,
        status: "cancelled",
      }),
      LeaveRequest.countDocuments({
        doctorId: doctor._id,
        status: "pending",
      }),
    ]);

    return res.status(200).json({
      success: true,
      dashboard: {
        totalAppointments,
        todayAppointments,
        upcomingAppointments,
        completedAppointments,
        cancelledAppointments,
        pendingLeaves,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const updateMyDoctorProfile = async (req, res) => {
  try {
    const { name, specialization, contactNumber, clinicName, timeZone } = req.body;

    const doctor = await Doctor.findOne({ userId: req.user._id });

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor profile not found",
      });
    }

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Name cannot be empty",
        });
      }

      doctor.name = name.trim();

      // Keep the linked login account name in sync
      await User.findByIdAndUpdate(req.user._id, {
        name: name.trim(),
      });
    }

    if (specialization !== undefined) doctor.specialization = specialization.trim();
    if (contactNumber !== undefined) doctor.contactNumber = contactNumber.trim();
    if (clinicName !== undefined) doctor.clinicName = clinicName.trim();
    if (timeZone !== undefined) {
      if (typeof timeZone !== "string" || !isValidTimeZone(timeZone)) {
        return res.status(400).json({ success: false, message: "timeZone must be a valid IANA timezone, such as Asia/Kolkata" });
      }
      doctor.timeZone = timeZone;
    }

    await doctor.save();

    return res.status(200).json({
      success: true,
      message: "Doctor profile updated successfully",
      doctor,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

