import LeaveRequest from "../models/LeaveRequest.js";

export async function hasApprovedLeave(doctorId, date, session) {
  let query = LeaveRequest.exists({
    doctorId,
    status: "approved",
    startDate: { $lte: date },
    endDate: { $gte: date },
  });
  if (session) query = query.session(session);
  return Boolean(await query);
}
