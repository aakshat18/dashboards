import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { emitToUser } from "../config/socket.js";

function publishNotification(notification) {
  if (notification) {
    emitToUser(notification.userId, "notificationCreated", notification.toObject());
  }
  return notification;
}

export const createUserNotification = async ({
  userId,
  title,
  message,
  type = "general",
}) => {
  try {
    return publishNotification(await Notification.create({ userId, title, message, type }));
  } catch (error) {
    console.error("Notification could not be saved:", error.message);
    return null;
  }
};

export const createRoleNotifications = async ({
  role,
  title,
  message,
  type = "general",
}) => {
  try {
    const users = await User.find({ role, isActive: true }).select("_id");
    if (!users.length) return [];

    const notifications = await Notification.insertMany(
      users.map(({ _id }) => ({ userId: _id, title, message, type }))
    );
    notifications.forEach(publishNotification);
    return notifications;
  } catch (error) {
    console.error("Role notifications could not be saved:", error.message);
    return [];
  }
};
