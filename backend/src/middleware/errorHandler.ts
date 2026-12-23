import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/errors";
import { logger } from "../utils/logger";

/**
 * Every error response has the same shape:
 *   { "error": { "code": "validation_error", "message": "...", "details": ... } }
 */
const body = (code: string, message: string, details: unknown = {}) => ({ error: { code, message, details } });

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json(body("not_found", `Route not found: ${req.method} ${req.path}`));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json(body(err.code, err.message, err.details));
    return;
  }
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    res.status(400).json(body("validation_error", "Validation failed.", details));
    return;
  }
  // body-parser errors: malformed JSON, payload too large
  const status = typeof err?.status === "number" ? err.status : undefined;
  if (status === 400 && err.type === "entity.parse.failed") {
    res.status(400).json(body("bad_request", "Request body is not valid JSON."));
    return;
  }
  if (status === 413) {
    res.status(413).json(body("payload_too_large", "Request body is too large."));
    return;
  }
  // Anything else is a bug: log the details, but never leak them to the client.
  logger.error({ err, method: req.method, path: req.path }, "Unhandled error");
  res.status(500).json(body("server_error", "An unexpected error occurred."));
};
