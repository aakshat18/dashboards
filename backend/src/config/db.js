const mongoose = require("mongoose");

async function connectDatabase() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");
  mongoose.set("strictQuery", true);
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("Connected to MongoDB.");
}

module.exports = connectDatabase;
