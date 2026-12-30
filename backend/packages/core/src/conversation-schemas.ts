import { z } from "zod";

export const CONVERSATION_ROLES = ["guest", "host"] as const;

export type ConversationRole = (typeof CONVERSATION_ROLES)[number];

export const MAX_MESSAGE_BODY_LENGTH = 2000;
export const CONVERSATION_POLL_INTERVAL_MS = 5_000;

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

export const conversationRoleSchema = z.enum(CONVERSATION_ROLES, {
  errorMap: () => ({
    message: "Conversation role must be guest or host.",
  }),
});

export const conversationIdParamSchema = z
  .string()
  .uuid("Invalid conversation identifier.");

export const createOrOpenConversationSchema = z
  .object({
    listing_id: z
      .string({ invalid_type_error: "Listing ID must be a string." })
      .uuid("Invalid listing identifier.")
      .nullish()
      .transform((value) => value ?? undefined),
    booking_id: z
      .string({ invalid_type_error: "Booking ID must be a string." })
      .uuid("Invalid booking identifier.")
      .nullish()
      .transform((value) => value ?? undefined),
  })
  .strict()
  .refine(
    (data) => data.listing_id !== undefined || data.booking_id !== undefined,
    {
      message: "Either listing_id or booking_id is required.",
    },
  );

export type CreateOrOpenConversationInput = z.infer<
  typeof createOrOpenConversationSchema
>;

export const sendConversationMessageSchema = z
  .object({
    body: z
      .string({
        required_error: "Message body is required.",
        invalid_type_error: "Message body must be a string.",
      })
      .refine(noNullByte, "Message body contains invalid characters.")
      .transform((value) => value.trim())
      .refine((value) => value.length >= 1, "Message body cannot be empty.")
      .refine(
        (value) => value.length <= MAX_MESSAGE_BODY_LENGTH,
        `Message body must be at most ${MAX_MESSAGE_BODY_LENGTH} characters.`,
      ),
  })
  .strict();

export type SendConversationMessageInput = z.infer<
  typeof sendConversationMessageSchema
>;
