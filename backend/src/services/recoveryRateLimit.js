const { createHmac } = require("node:crypto");
const pool = require("../databasePool");

async function limit(key, maximum) {
    const rateKey = createHmac("sha256", process.env.SESSION_SECRET).update(key).digest("hex");
    await pool.query("DELETE FROM password_reset_rate_limit WHERE expires_at < NOW() - INTERVAL 1 DAY LIMIT 50");
    await pool.query(
        `INSERT INTO password_reset_rate_limit (rate_key, attempts, expires_at)
         VALUES (?, 1, DATE_ADD(NOW(), INTERVAL 15 MINUTE))
         ON DUPLICATE KEY UPDATE
             attempts = IF(expires_at <= NOW(), 1, attempts + 1),
             expires_at = IF(expires_at <= NOW(), DATE_ADD(NOW(), INTERVAL 15 MINUTE), expires_at)`,
        [rateKey]
    );
    const [rows] = await pool.query("SELECT attempts FROM password_reset_rate_limit WHERE rate_key = ?", [rateKey]);
    return rows[0].attempts <= maximum;
}

module.exports = { limit };
