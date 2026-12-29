CREATE TABLE "listing_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"url" text NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listing_photos_sort_order_check" CHECK ("listing_photos"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"property_type" text NOT NULL,
	"city" text NOT NULL,
	"neighborhood" text NOT NULL,
	"full_address" text DEFAULT '' NOT NULL,
	"check_in_instructions" text,
	"house_rules" text,
	"max_guests" integer NOT NULL,
	"bedrooms" integer NOT NULL,
	"beds" integer NOT NULL,
	"bathrooms" numeric(3, 1) NOT NULL,
	"amenities" text[] DEFAULT '{}'::text[] NOT NULL,
	"nightly_price_cents" integer NOT NULL,
	"cleaning_fee_cents" integer DEFAULT 0 NOT NULL,
	"min_nights" integer DEFAULT 1 NOT NULL,
	"cancellation_policy" text DEFAULT 'flexible' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"avg_rating" numeric(3, 2),
	"review_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listings_property_type_check" CHECK ("listings"."property_type" IN ('apartment', 'house', 'villa', 'studio', 'private_room')),
	CONSTRAINT "listings_cancellation_policy_check" CHECK ("listings"."cancellation_policy" IN ('flexible', 'moderate', 'strict')),
	CONSTRAINT "listings_status_check" CHECK ("listings"."status" IN ('draft', 'published', 'unlisted', 'suspended')),
	CONSTRAINT "listings_max_guests_check" CHECK ("listings"."max_guests" >= 1 AND "listings"."max_guests" <= 50),
	CONSTRAINT "listings_bedrooms_check" CHECK ("listings"."bedrooms" >= 0 AND "listings"."bedrooms" <= 50),
	CONSTRAINT "listings_beds_check" CHECK ("listings"."beds" >= 1 AND "listings"."beds" <= 100),
	CONSTRAINT "listings_bathrooms_check" CHECK ("listings"."bathrooms" >= 0.5 AND "listings"."bathrooms" <= 50.0 AND ("listings"."bathrooms" * 2) = trunc("listings"."bathrooms" * 2)),
	CONSTRAINT "listings_nightly_price_cents_check" CHECK ("listings"."nightly_price_cents" >= 0),
	CONSTRAINT "listings_cleaning_fee_cents_check" CHECK ("listings"."cleaning_fee_cents" >= 0),
	CONSTRAINT "listings_min_nights_check" CHECK ("listings"."min_nights" >= 1 AND "listings"."min_nights" <= 365),
	CONSTRAINT "listings_avg_rating_check" CHECK ("listings"."avg_rating" IS NULL OR ("listings"."avg_rating" >= 1.00 AND "listings"."avg_rating" <= 5.00)),
	CONSTRAINT "listings_review_count_check" CHECK ("listings"."review_count" >= 0),
	CONSTRAINT "listings_amenities_check" CHECK ("listings"."amenities" <@ ARRAY['wifi', 'kitchen', 'ac', 'washer', 'parking', 'pool', 'workspace', 'tv', 'pet_friendly', 'self_checkin']::text[]),
	CONSTRAINT "listings_published_fields_check" CHECK ("listings"."status" <> 'published' OR ("listings"."nightly_price_cents" > 0 AND length(btrim("listings"."description")) > 0 AND length(btrim("listings"."full_address")) > 0))
);
--> statement-breakpoint
ALTER TABLE "listing_photos" ADD CONSTRAINT "listing_photos_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listing_photos_listing_sort_idx" ON "listing_photos" USING btree ("listing_id","sort_order");--> statement-breakpoint
CREATE INDEX "listings_host_id_idx" ON "listings" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "listings_status_created_at_idx" ON "listings" USING btree ("status","created_at");