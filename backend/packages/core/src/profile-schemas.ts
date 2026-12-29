import { z } from "zod";

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

function optionalNullableText(label: string, maxLength: number) {
  // Use .nullable() instead of z.union so string length/NUL failures keep specific field messages.
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters.`)
    .refine(noNullByte, `${label} contains invalid characters.`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional();
}

// Dedicated PATCH schema with no defaults so omitted fields are never silently overwritten.
export const updateProfileSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(1, "Full name is required.")
      .max(100, "Full name must be at most 100 characters.")
      .refine(noNullByte, "Full name contains invalid characters.")
      .optional(),
    phone: optionalNullableText("Phone", 30),
    bio: optionalNullableText("Bio", 500),
  })
  .refine(
    (data) =>
      data.full_name !== undefined || data.phone !== undefined || data.bio !== undefined,
    {
      message: "At least one profile field (full_name, phone, or bio) must be provided.",
    },
  );

export const updateModeSchema = z.object({
  active_mode: z.enum(["guest", "host"], {
    errorMap: () => ({ message: "Active mode must be either 'guest' or 'host'." }),
  }),
});

export const userIdParamSchema = z.string().uuid("Invalid user identifier.");

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdateModeInput = z.infer<typeof updateModeSchema>;
