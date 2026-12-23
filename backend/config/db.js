const mongoose = require("mongoose");
const { watchMongo } = require("../utils/apiStats");

const connectDB = async () => {
  // monitorCommands feeds query timings to the Live Metrics page (names and durations only).
  const conn = await mongoose.connect(process.env.MONGO_URI, { monitorCommands: true });
  watchMongo(conn.connection.getClient());
  console.log(`MongoDB connected: ${conn.connection.host}`);
};

module.exports = connectDB;
