// Runs before every test file: defines the environment the app reads at import time.
import "dotenv/config"; // picks up DB_USER / DB_PASSWORD from .env if present

process.env.NODE_ENV = "test";
process.env.DB_USER ??= "im_user";
process.env.DB_PASSWORD ??= "im_pass";
// Tests wipe tables, so they must never touch the development database.
process.env.DB_NAME = process.env.TEST_DB_NAME ?? "fixtrack_test";
process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL ??= "true";
process.env.BCRYPT_ROUNDS ??= "4"; // fast hashing in tests
process.env.AUTH_RATE_LIMIT_MAX ??= "1000";
process.env.CHAT_RATE_LIMIT_MAX ??= "1000";
process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123456";
process.env.FRONTEND_URL ??= "http://localhost:5173";
