import Booking from "../models/Booking.js";
import QueueCounter from "../models/QueueCounter.js";

// Keep the current token on the earliest confirmed appointment that has not
// yet been called. This skips cancelled or otherwise inactive tokens.
export async function syncQueueCounter(doctorId, date, minimumTokenNumber, session) {
  let counterQuery = QueueCounter.findOne({ doctorId, date });
  if (session) counterQuery = counterQuery.session(session);
  let counter = await counterQuery;
  if (!counter) return null;

  // Avoid overwriting a counter changed by another request while we looked up
  // the next active booking. Retry once against the newer counter value.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const floor = Math.max(
      counter.currentTokenNumber,
      minimumTokenNumber ?? counter.currentTokenNumber
    );
    let nextBookingQuery = Booking.findOne({
      doctorId,
      appointmentDate: date,
      status: "confirmed",
      tokenNumber: { $gte: floor },
    })
      .sort({ tokenNumber: 1 })
      .select("tokenNumber");
    if (session) nextBookingQuery = nextBookingQuery.session(session);
    const nextBooking = await nextBookingQuery;
    const nextTokenNumber = nextBooking
      ? nextBooking.tokenNumber
      : counter.lastTokenNumber + 1;

    if (counter.currentTokenNumber === nextTokenNumber) return counter;

    const updateOptions = { new: true };
    if (session) updateOptions.session = session;
    const updated = await QueueCounter.findOneAndUpdate(
      {
        _id: counter._id,
        currentTokenNumber: counter.currentTokenNumber,
        lastTokenNumber: counter.lastTokenNumber,
      },
      { $set: { currentTokenNumber: nextTokenNumber } },
      updateOptions
    );

    if (updated) return updated;

    let refreshedCounterQuery = QueueCounter.findById(counter._id);
    if (session) refreshedCounterQuery = refreshedCounterQuery.session(session);
    counter = await refreshedCounterQuery;
    if (!counter) return null;
  }

  return counter;
}
