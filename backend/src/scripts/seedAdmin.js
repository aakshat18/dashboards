require("dotenv").config({ path: require("path").resolve(__dirname, "../../../.env") });
const connectDatabase = require("../config/db");
const User = require("../models/User");

async function seedAdmin() {
  const { SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD } = process.env;
  if (!SEED_ADMIN_NAME || !SEED_ADMIN_EMAIL || !SEED_ADMIN_PASSWORD) {
    throw new Error("Set SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, and SEED_ADMIN_PASSWORD before seeding.");
  }
  if (SEED_ADMIN_PASSWORD.length < 12) throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters.");
  await connectDatabase();
  const email = SEED_ADMIN_EMAIL.trim().toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) throw new Error("An account already exists for SEED_ADMIN_EMAIL; refusing to overwrite it.");
  await User.create({ name: SEED_ADMIN_NAME, email, password: SEED_ADMIN_PASSWORD, role: "admin" });
  console.log(`Created admin account for ${email}.`);
  await require("mongoose").disconnect();
}

seedAdmin().catch(async (error) => {
  console.error(error.message);
  await require("mongoose").disconnect();
  process.exitCode = 1;
});
