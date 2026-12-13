import dotenv from "dotenv";
import { createServer } from "node:http";
import app from "./src/app.js";
import connectDB from "./src/config/db.js";
import { initializeSocket } from "./src/config/socket.js";
import mongoose from "mongoose";

dotenv.config();

const PORT = process.env.PORT || 5000;

function validateEnvironment() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required");
  }
  const secret = process.env.JWT_SECRET;
  if (
    !secret ||
    secret.length < 32 ||
    secret === "your_jwt_secret" ||
    secret === "secret"
  ) {
    throw new Error(
      "A strong JWT_SECRET of at least 32 characters is required"
    );
  }
}
const startServer = async () => {
  validateEnvironment();
  await connectDB();
  const server = createServer(app);
  initializeSocket(server);

  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log("Socket.IO ready for authenticated clients");
  });

  const shutdown = async (signal) => {
    console.log(`${signal} received. Closing server gracefully.`);
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  };

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
};

startServer().catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exit(1);
});
