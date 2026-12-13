import dotenv from "dotenv";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "../models/User.js";
import connectDB from "../config/db.js";
import { isStrongPassword, isValidEmail } from "../utils/validation.js";

dotenv.config();

const createAdmin = async () => {
  try {
    await connectDB();

    const name = process.env.ADMIN_NAME?.trim();
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!name || !isValidEmail(email)) throw new Error("ADMIN_NAME and a valid ADMIN_EMAIL are required");
    if (!isStrongPassword(password)) {
      throw new Error("ADMIN_PASSWORD must be at least 12 characters and include upper/lowercase letters, a number and a symbol");
    }

    const existingAdmin = await User.findOne({
      email,
    });

    if (existingAdmin) {
      console.log("Admin already exists");
      return;
    }

    const hashedPassword = await bcrypt.hash(
      password,
      10
    );

    await User.create({
      name,
      email,
      password: hashedPassword,
      role: "admin",
    });

    console.log("Initial admin created successfully");
  } catch (error) {
    console.error("Admin creation failed:", error.message);
  } finally {
    await mongoose.disconnect();
  }
};

createAdmin();
