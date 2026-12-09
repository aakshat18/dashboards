require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
const http = require("http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const { Server } = require("socket.io");
const connectDatabase = require("./config/db");
const { authenticate } = require("./middleware/auth");
const { notFound, errorHandler } = require("./middleware/errors");

async function startServer() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error("JWT_SECRET must be set to a random value of at least 32 characters.");
  await connectDatabase();
  const app = express();
  const server = http.createServer(app);
  const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173,http://127.0.0.1:5173").split(",").map((origin) => origin.trim());
  const io = new Server(server, { cors: { origin: allowedOrigins, methods: ["GET", "POST", "PATCH", "DELETE"] } });
  app.set("io", io);
  app.use(helmet());
  app.use(cors({ origin: allowedOrigins }));
  app.use(express.json({ limit: "1mb" }));
  app.use(morgan("dev"));
  app.get("/api/health", (req, res) => res.json({ status: "ok" }));
  app.use("/api/auth", require("./routes/auth"));
  app.use("/api/doctors", require("./routes/doctors"));
  app.use("/api/appointments", require("./routes/appointments"));
  app.use("/api/slots", require("./routes/slots"));
  app.use("/api/leaves", require("./routes/leaves"));
  app.use("/api/dashboard", require("./routes/dashboard"));
  io.use((socket, next) => {
    try {
      const jwt = require("jsonwebtoken");
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Authentication required."));
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch { next(new Error("Invalid session.")); }
  });
  io.on("connection", (socket) => {
    if (socket.user.role === "doctor") socket.join(`doctor:${socket.user.sub}`);
  });
  app.use(notFound);
  app.use(errorHandler);
  const port = Number(process.env.PORT || 5000);
  server.listen(port, () => console.log(`Careflow API listening on port ${port}.`));
}

startServer().catch((error) => {
  console.error(`Startup failed: ${error.message}`);
  process.exitCode = 1;
});
