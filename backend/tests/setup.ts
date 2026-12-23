// Runs before every test file: defines the environment the app reads at import time.
process.env.NODE_ENV = "test";
process.env.DB_USER ??= "im_user";
process.env.DB_PASSWORD ??= "im_pass";
process.env.DB_NAME ??= "fixtrack_test";
process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123456";
process.env.FRONTEND_URL ??= "http://localhost:5173";
