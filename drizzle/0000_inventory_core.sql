CREATE TABLE "facility" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"workspace" text DEFAULT 'operational' NOT NULL,
	"is_simulated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "facility_code_unique" UNIQUE("code"),
	CONSTRAINT "facility_type_valid" CHECK ("facility"."type" in ('tertiary_hospital','district_hospital','community_health_centre','primary_health_centre','regional_warehouse')),
	CONSTRAINT "facility_workspace_valid" CHECK ("facility"."workspace" in ('operational','exploration'))
);
--> statement-breakpoint
CREATE TABLE "idempotency_record" (
	"key" text PRIMARY KEY NOT NULL,
	"operation" text NOT NULL,
	"request_hash" text NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_batch" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "inventory_batch_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"facility_id" uuid NOT NULL,
	"medicine_id" uuid NOT NULL,
	"batch_number" text NOT NULL,
	"expiry_date" date NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"unit_cost" numeric(12, 4),
	"on_hand" integer DEFAULT 0 NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	"quarantined" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_batch_natural_key" UNIQUE("facility_id","medicine_id","batch_number"),
	CONSTRAINT "inventory_batch_status_valid" CHECK ("inventory_batch"."status" in ('active','quarantined','recalled','damaged')),
	CONSTRAINT "inventory_batch_on_hand_nonneg" CHECK ("inventory_batch"."on_hand" >= 0),
	CONSTRAINT "inventory_batch_reserved_nonneg" CHECK ("inventory_batch"."reserved" >= 0),
	CONSTRAINT "inventory_batch_quarantined_nonneg" CHECK ("inventory_batch"."quarantined" >= 0),
	CONSTRAINT "inventory_batch_commitments_within_on_hand" CHECK ("inventory_batch"."reserved" + "inventory_batch"."quarantined" <= "inventory_batch"."on_hand")
);
--> statement-breakpoint
CREATE TABLE "inventory_movement" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "inventory_movement_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"batch_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"quantity_delta" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"reservation_id" bigint,
	"reason" text,
	"actor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movement_idempotent" UNIQUE("idempotency_key","batch_id"),
	CONSTRAINT "inventory_movement_kind_valid" CHECK ("inventory_movement"."kind" in ('receipt','dispatch','adjustment','write_off')),
	CONSTRAINT "inventory_movement_nonzero" CHECK ("inventory_movement"."quantity_delta" <> 0)
);
--> statement-breakpoint
CREATE TABLE "medicine" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"strength" text NOT NULL,
	"form" text NOT NULL,
	"unit" text NOT NULL,
	"criticality_tier" smallint NOT NULL,
	"storage_class" text DEFAULT 'ambient' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "medicine_code_unique" UNIQUE("code"),
	CONSTRAINT "medicine_tier_valid" CHECK ("medicine"."criticality_tier" between 1 and 3),
	CONSTRAINT "medicine_storage_valid" CHECK ("medicine"."storage_class" in ('ambient','cold_chain'))
);
--> statement-breakpoint
CREATE TABLE "reservation" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reservation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"batch_id" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"consumed_quantity" integer DEFAULT 0 NOT NULL,
	"released_quantity" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"owner_ref" text NOT NULL,
	"request_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservation_request_batch" UNIQUE("request_key","batch_id"),
	CONSTRAINT "reservation_quantity_positive" CHECK ("reservation"."quantity" > 0),
	CONSTRAINT "reservation_parts_nonneg" CHECK ("reservation"."consumed_quantity" >= 0 and "reservation"."released_quantity" >= 0),
	CONSTRAINT "reservation_parts_within_quantity" CHECK ("reservation"."consumed_quantity" + "reservation"."released_quantity" <= "reservation"."quantity"),
	CONSTRAINT "reservation_status_valid" CHECK ("reservation"."status" in ('active','consumed','released','closed'))
);
--> statement-breakpoint
ALTER TABLE "inventory_batch" ADD CONSTRAINT "inventory_batch_facility_id_facility_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_batch" ADD CONSTRAINT "inventory_batch_medicine_id_medicine_id_fk" FOREIGN KEY ("medicine_id") REFERENCES "public"."medicine"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movement" ADD CONSTRAINT "inventory_movement_batch_id_inventory_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."inventory_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation" ADD CONSTRAINT "reservation_batch_id_inventory_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."inventory_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_batch_lookup" ON "inventory_batch" USING btree ("facility_id","medicine_id","expiry_date");--> statement-breakpoint
CREATE INDEX "inventory_movement_batch" ON "inventory_movement" USING btree ("batch_id","id");--> statement-breakpoint
CREATE INDEX "reservation_owner" ON "reservation" USING btree ("owner_ref");--> statement-breakpoint
CREATE INDEX "reservation_batch_active" ON "reservation" USING btree ("batch_id") WHERE "reservation"."status" = 'active';