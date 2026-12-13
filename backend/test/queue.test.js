import "dotenv/config";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../src/models/User.js";
import Doctor from "../src/models/Doctor.js";
import Slot from "../src/models/Slot.js";
import Booking from "../src/models/Booking.js";
import QueueCounter from "../src/models/QueueCounter.js";
import { createBooking, cancelBooking, getMyQueueStatus } from "../src/controllers/bookingController.js";
import { updateAppointmentStatus } from "../src/controllers/doctorController.js";
import { updateDoctor } from "../src/controllers/adminController.js";
import { getClinicDate } from "../src/utils/date.js";

const testUri = process.env.TEST_MONGO_URI;
if (!testUri || !new URL(testUri).pathname.slice(1).startsWith("appointment_queue_codex_test_")) {
  throw new Error("Set TEST_MONGO_URI to a dedicated appointment_queue_codex_test_* database.");
}

const isoDate = (date) => date.toISOString().slice(0, 10);
const futureDate = (daysAhead) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return isoDate(date);
};

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

async function invoke(handler, req) {
  const res = makeResponse();
  await handler(req, res);
  return res;
}

let doctorUser;
let doctor;
let customers;
let slots;

before(async () => {
  await mongoose.connect(testUri);
  await mongoose.connection.dropDatabase();
  await Promise.all([
    User.init(), Doctor.init(), Slot.init(), Booking.init(), QueueCounter.init(),
  ]);

  doctorUser = await User.create({
    name: "Queue Test Doctor",
    email: "queue-doctor@example.test",
    password: "test-password",
    role: "doctor",
  });
  doctor = await Doctor.create({
    userId: doctorUser._id,
    name: "Queue Test Doctor",
    specialization: "General Medicine",
    contactNumber: "0000000000",
    clinicName: "Queue Test Clinic",
  });
  customers = await User.create([
    { name: "Patient One", email: "patient-one@example.test", password: "test-password", role: "customer" },
    { name: "Patient Two", email: "patient-two@example.test", password: "test-password", role: "customer" },
    { name: "Patient Three", email: "patient-three@example.test", password: "test-password", role: "customer" },
  ]);

  const dates = [futureDate(2), futureDate(12), getClinicDate(new Date(), "Asia/Kolkata")];
  const createdSlots = await Slot.create(dates.map((date, index) => ({
    doctorId: doctor._id,
    date,
    startTime: "23:30",
    endTime: "23:59",
    capacity: 3,
  })));
  slots = { firstDate: createdSlots[0], secondDate: createdSlots[1], today: createdSlots[2] };
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("issues independent daily tokens, skips cancellations, advances the doctor queue, and schedules future bookings", async () => {
  const first = await invoke(createBooking, {
    user: customers[0],
    body: { doctorId: doctor._id, slotId: slots.firstDate._id },
  });
  const second = await invoke(createBooking, {
    user: customers[1],
    body: { doctorId: doctor._id, slotId: slots.firstDate._id },
  });
  const otherDay = await invoke(createBooking, {
    user: customers[0],
    body: { doctorId: doctor._id, slotId: slots.secondDate._id },
  });

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
  assert.equal(otherDay.statusCode, 201);
  assert.equal(first.body.booking.tokenNumber, 1);
  assert.equal(second.body.booking.tokenNumber, 2);
  assert.equal(otherDay.body.booking.tokenNumber, 1, "a new date gets its own token sequence");
  assert.equal((await Slot.findById(slots.firstDate._id)).bookedCount, 2);

  const duplicate = await invoke(createBooking, {
    user: customers[0],
    body: { doctorId: doctor._id, slotId: slots.firstDate._id },
  });
  assert.equal(duplicate.statusCode, 409, "duplicate bookings do not consume another place or token");
  assert.equal((await QueueCounter.findOne({ doctorId: doctor._id, date: slots.firstDate.date })).lastTokenNumber, 2);

  const futureQueue = await invoke(getMyQueueStatus, {
    user: customers[0],
    params: { id: first.body.booking._id },
  });
  assert.equal(futureQueue.body.queue.queueState, "scheduled");
  assert.equal(futureQueue.body.queue.isYourTurn, false, "future bookings are not currently being served");

  const cancelled = await invoke(cancelBooking, {
    user: customers[0],
    params: { id: first.body.booking._id },
  });
  assert.equal(cancelled.statusCode, 200);
  assert.equal((await Slot.findById(slots.firstDate._id)).bookedCount, 1);
  const afterCancelCounter = await QueueCounter.findOne({ doctorId: doctor._id, date: slots.firstDate.date });
  assert.equal(afterCancelCounter.currentTokenNumber, 2, "current token skips the cancelled first patient");

  const third = await invoke(createBooking, {
    user: customers[2],
    body: { doctorId: doctor._id, slotId: slots.firstDate._id },
  });
  assert.equal(third.statusCode, 201);
  assert.equal(third.body.booking.tokenNumber, 3, "cancelled token numbers are not reused");
  assert.equal((await Slot.findById(slots.firstDate._id)).bookedCount, 2);
  const thirdQueue = await invoke(getMyQueueStatus, {
    user: customers[2],
    params: { id: third.body.booking._id },
  });
  assert.equal(thirdQueue.body.queue.peopleAhead, 1, "the remaining confirmed patient is ahead");

  const todayFirst = await invoke(createBooking, {
    user: customers[0],
    body: { doctorId: doctor._id, slotId: slots.today._id },
  });
  const todaySecond = await invoke(createBooking, {
    user: customers[1],
    body: { doctorId: doctor._id, slotId: slots.today._id },
  });
  assert.equal(todayFirst.body.booking.tokenNumber, 1);
  assert.equal(todaySecond.body.booking.tokenNumber, 2);

  const activeQueue = await invoke(getMyQueueStatus, {
    user: customers[0],
    params: { id: todayFirst.body.booking._id },
  });
  assert.equal(activeQueue.body.queue.queueState, "your_turn");
  assert.equal(activeQueue.body.queue.isYourTurn, true);

  const completed = await invoke(updateAppointmentStatus, {
    user: doctorUser,
    params: { id: todayFirst.body.booking._id },
    body: { status: "completed" },
  });
  assert.equal(completed.statusCode, 200);
  assert.equal(completed.body.currentTokenNumber, 2, "doctor completion advances to the next confirmed patient");

  const nextPatientQueue = await invoke(getMyQueueStatus, {
    user: customers[1],
    params: { id: todaySecond.body.booking._id },
  });
  assert.equal(nextPatientQueue.body.queue.isYourTurn, true);
});

test("admin booking only books for an existing active customer", async () => {
  const admin = await User.create({
    name: "Queue Test Admin",
    email: "queue-admin@example.test",
    password: "test-password",
    role: "admin",
  });
  const slot = await Slot.create({
    doctorId: doctor._id,
    date: futureDate(5),
    startTime: "11:00",
    endTime: "11:30",
    capacity: 1,
  });

  const booking = await invoke(createBooking, {
    user: admin,
    body: {
      doctorId: doctor._id,
      slotId: slot._id,
      customerEmail: customers[0].email,
      patientName: customers[0].name,
    },
  });
  assert.equal(booking.statusCode, 201);
  assert.equal(booking.body.booking.customerId.toString(), customers[0]._id.toString());

  const unavailableSlot = await Slot.create({
    doctorId: doctor._id,
    date: futureDate(6),
    startTime: "11:00",
    endTime: "11:30",
    capacity: 1,
  });
  const unknownCustomer = await invoke(createBooking, {
    user: admin,
    body: {
      doctorId: doctor._id,
      slotId: unavailableSlot._id,
      customerEmail: "not-registered@example.test",
    },
  });
  assert.equal(unknownCustomer.statusCode, 404);
  assert.equal((await Slot.findById(unavailableSlot._id)).bookedCount, 0);
});

test("admin doctor edits keep the login user and doctor profile in sync", async () => {
  const user = await User.create({
    name: "Doctor Before Edit",
    email: "doctor-before-edit@example.test",
    password: "test-password",
    role: "doctor",
  });
  const profile = await Doctor.create({
    userId: user._id,
    name: user.name,
    specialization: "General Medicine",
    contactNumber: "1111111111",
    clinicName: "Queue Test Clinic",
  });

  const response = await invoke(updateDoctor, {
    params: { id: profile._id },
    body: {
      name: "Doctor After Edit",
      email: "doctor-after-edit@example.test",
      specialization: "Cardiology",
      contactNumber: "2222222222",
      clinicName: "Updated Test Clinic",
    },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.doctor.name, "Doctor After Edit");

  const updatedUser = await User.findById(user._id);
  const updatedDoctor = await Doctor.findById(profile._id);
  assert.equal(updatedUser.name, "Doctor After Edit");
  assert.equal(updatedUser.email, "doctor-after-edit@example.test");
  assert.equal(updatedDoctor.name, "Doctor After Edit");
  assert.equal(updatedDoctor.specialization, "Cardiology");
  assert.equal(updatedDoctor.contactNumber, "2222222222");
});

