import { z } from "zod";

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email must be at most 254 characters.")
  .email("Enter a valid email address.")
  .refine(noNullByte, "Email contains invalid characters.");

const newPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .refine(noNullByte, "Password contains invalid characters.");

export const registerSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  full_name: z
    .string()
    .trim()
    .min(1, "Full name is required.")
    .max(100, "Full name must be at most 100 characters.")
    .refine(noNullByte, "Full name contains invalid characters."),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required.")
    .max(128, "Password must be at most 128 characters.")
    .refine(noNullByte, "Password contains invalid characters."),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, "Reset code is required.")
    .max(256, "Reset code must be at most 256 characters.")
    .refine(noNullByte, "Reset code contains invalid characters."),
  new_password: newPasswordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
