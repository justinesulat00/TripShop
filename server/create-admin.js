const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { pool, initializeDatabase } = require("./database");

async function main() {
  try {
    const username = process.env.ADMIN_USERNAME;
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    if (!username || !/^[a-zA-Z0-9_]{3,32}$/.test(username)) {
      throw new Error("Set ADMIN_USERNAME to 3–32 letters, numbers, or underscores.");
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Set ADMIN_EMAIL to a valid email address.");
    }
    if (!password || password.length < 12 || password.length > 128) {
      throw new Error("Set ADMIN_PASSWORD to 12–128 characters.");
    }

    await initializeDatabase();
    const salt = crypto.randomBytes(16).toString("hex");
    const scrypt = promisify(crypto.scrypt);
    const derived = await scrypt(password, salt, 64);
    try {
      await pool.query(
        `INSERT INTO users (username, email, password_hash, role)
         VALUES ($1, $2, $3, 'admin')`,
        [username, email.toLowerCase(), `scrypt$${salt}$${derived.toString("hex")}`],
      );
    } catch (error) {
      if (error.code === "23505") {
        throw new Error("An account with that username or email already exists.");
      }
      throw error;
    }
    console.log(`Admin account '${username}' created.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`Unable to create admin: ${error.message}`);
  process.exitCode = 1;
});
