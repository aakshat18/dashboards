
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { parseCookie } from "cookie";
import Doctor from "../models/Doctor.js";
import User from "../models/User.js";

let io;

function getAllowedOrigins() {
  return (process.env.FRONTEND_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function initializeSocket(httpServer) {
  const allowedOrigins = getAllowedOrigins();

  io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }

        return callback(new Error("Origin not allowed"));
      },
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookie(socket.handshake.headers.cookie || "");      
       const token = cookies.careflow_token;

      if (!token) {
        return next(new Error("Authentication required"));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      const user = await User.findById(decoded.id)
        .select("_id role isActive");

      if (!user || !user.isActive) {
        return next(new Error("Account is unavailable"));
      }

      socket.data.userId = user._id.toString();
      socket.data.role = user.role;

      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", async (socket) => {
    const { userId, role } = socket.data;

    socket.join(`user:${userId}`);
    socket.join(`role:${role}`);

    if (role === "doctor") {
      try {
        const doctor = await Doctor.findOne({ userId }).select("_id");

        if (doctor) {
          socket.join(`doctor:${doctor._id}`);
        }
      } catch (error) {
        console.error(
          "Could not join doctor socket room:",
          error.message
        );
        socket.disconnect(true);
      }
    }
  });

  return io;
}

export function emitToUser(userId, event, payload) {
  if (io && userId) {
    io.to(`user:${userId}`).emit(event, payload);
  }
}

export function emitToRole(role, event, payload) {
  if (io && role) {
    io.to(`role:${role}`).emit(event, payload);
  }
}

export function emitToDoctor(doctorId, event, payload) {
  if (io && doctorId) {
    io.to(`doctor:${doctorId}`).emit(event, payload);
  }
}
