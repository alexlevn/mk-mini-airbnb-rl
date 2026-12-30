CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"guest_id" uuid NOT NULL,
	"check_in" date NOT NULL,
	"check_out" date NOT NULL,
	"nights" integer NOT NULL,
	"guests_count" integer NOT NULL,
	"nightly_price_snapshot_cents" integer NOT NULL,
	"cleaning_fee_snapshot_cents" integer DEFAULT 0 NOT NULL,
	"total_price_cents" bigint NOT NULL,
	"cancellation_policy_snapshot" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"guest_note" text,
	"host_decline_reason" text,
	"cancel_reason" text,
	"cancel_penalty_type" text,
	"cancel_penalty_cents" bigint,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_dates_order_check" CHECK ("bookings"."check_out" > "bookings"."check_in"),
	CONSTRAINT "bookings_nights_check" CHECK ("bookings"."nights" >= 1 AND "bookings"."nights" <= 365 AND "bookings"."nights" = ("bookings"."check_out" - "bookings"."check_in")),
	CONSTRAINT "bookings_guests_count_check" CHECK ("bookings"."guests_count" >= 1 AND "bookings"."guests_count" <= 50),
	CONSTRAINT "bookings_nightly_price_snapshot_check" CHECK ("bookings"."nightly_price_snapshot_cents" > 0),
	CONSTRAINT "bookings_cleaning_fee_snapshot_check" CHECK ("bookings"."cleaning_fee_snapshot_cents" >= 0),
	CONSTRAINT "bookings_total_price_check" CHECK ("bookings"."total_price_cents" = ("bookings"."nights"::bigint * "bookings"."nightly_price_snapshot_cents"::bigint + "bookings"."cleaning_fee_snapshot_cents"::bigint)),
	CONSTRAINT "bookings_cancellation_policy_snapshot_check" CHECK ("bookings"."cancellation_policy_snapshot" IN ('flexible', 'moderate', 'strict')),
	CONSTRAINT "bookings_status_check" CHECK ("bookings"."status" IN ('pending', 'confirmed', 'declined', 'cancelled_by_guest', 'cancelled_by_host', 'expired', 'completed')),
	CONSTRAINT "bookings_cancel_penalty_type_check" CHECK ("bookings"."cancel_penalty_type" IS NULL OR "bookings"."cancel_penalty_type" IN ('free_cancel', 'late_cancel')),
	CONSTRAINT "bookings_cancel_penalty_cents_check" CHECK ("bookings"."cancel_penalty_cents" IS NULL OR "bookings"."cancel_penalty_cents" >= 0),
	CONSTRAINT "bookings_guest_note_length_check" CHECK ("bookings"."guest_note" IS NULL OR length("bookings"."guest_note") <= 500),
	CONSTRAINT "bookings_host_decline_reason_length_check" CHECK ("bookings"."host_decline_reason" IS NULL OR length("bookings"."host_decline_reason") <= 500),
	CONSTRAINT "bookings_cancel_reason_length_check" CHECK ("bookings"."cancel_reason" IS NULL OR length("bookings"."cancel_reason") <= 500)
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_guest_id_users_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_listing_status_dates_idx" ON "bookings" USING btree ("listing_id","status","check_in","check_out");--> statement-breakpoint
CREATE INDEX "bookings_guest_created_idx" ON "bookings" USING btree ("guest_id","created_at");--> statement-breakpoint
CREATE INDEX "bookings_status_expires_idx" ON "bookings" USING btree ("status","expires_at");
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_confirmed_no_overlap_excl" EXCLUDE USING gist ("listing_id" WITH =, daterange("check_in", "check_out", '[)') WITH &&) WHERE ("status" = 'confirmed');