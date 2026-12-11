import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();

async function initializeReplicaSet() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");

  const directUri = new URL(process.env.MONGO_URI);
  if (directUri.protocol !== "mongodb:") {
    throw new Error("This initializer supports local mongodb:// connections only");
  }
  directUri.searchParams.delete("replicaSet");
  directUri.searchParams.set("directConnection", "true");

  try {
    await mongoose.connect(directUri.toString(), { serverSelectionTimeoutMS: 5000 });
    const admin = mongoose.connection.db.admin();
    const hello = await admin.command({ hello: 1 });
    if (hello.setName) {
      console.log(`MongoDB is already a replica set (${hello.setName})`);
      return;
    }

    await admin.command({
      replSetInitiate: {
        _id: "rs0",
        members: [{ _id: 0, host: "127.0.0.1:27017" }],
      },
    });
    console.log("Replica set rs0 initialized. Wait a few seconds, then start CareQueue again.");
  } finally {
    await mongoose.disconnect();
  }
}

initializeReplicaSet().catch((error) => {
  console.error(`Could not initialize MongoDB replica set: ${error.message}`);
  process.exitCode = 1;
});
