// Vercel serverless entry for the Express API.
// The deployment filesystem is read-only except /tmp, so run from there (logs, uploads, backups).
try { process.chdir("/tmp"); } catch (e) {}
// Builds the Mongo URI from DB_HOST, DB_USER, DB_PASS (and optional DB_NAME) when DB_URI is not set.
if (!process.env.DB_URI && process.env.DB_HOST) {
  process.env.DB_URI = `mongodb+srv://${process.env.DB_USER}:${encodeURIComponent(process.env.DB_PASS)}@${process.env.DB_HOST}/${process.env.DB_NAME || "looma"}?retryWrites=true&w=majority`;
}
const app = require("../app");
const { connectDB } = require("../config/db.config");

let ready;
module.exports = async (req, res) => {
  try {
    ready = ready || connectDB();
    await ready;
  } catch (err) {
    console.error("DB connect failed:", err && err.message);
    ready = null;
    return res.status(500).json({ message: "Database connection failed" });
  }
  return app(req, res);
};
