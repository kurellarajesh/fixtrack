import { z } from "zod";
import { passwordSchema } from "./password";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);

export const registerSchema = z.object({
  email,
  password: passwordSchema,
  firstName: z.string().trim().min(1, "First name is required.").max(100),
  lastName: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(20).optional(),
});

export const loginSchema = z.object({ email, password: z.string().min(1, "Password is required.").max(200) });
export const refreshSchema = z.object({ refreshToken: z.string().min(1) });
