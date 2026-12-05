CREATE TABLE "consumption_record" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "consumption_record_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"facility_id" uuid NOT NULL,
	"medicine_id" uuid NOT NULL,
	"day" date NOT NULL,
	"quantity" integer NOT NULL,
	"status" text DEFAULT 'observed' NOT NULL,
	CONSTRAINT "consumption_record_day" UNIQUE("facility_id","medicine_id","day"),
	CONSTRAINT "consumption_quantity_nonneg" CHECK ("consumption_record"."quantity" >= 0),
	CONSTRAINT "consumption_status_valid" CHECK ("consumption_record"."status" in ('observed','censored'))
);
--> statement-breakpoint
CREATE TABLE "purchase_order" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "purchase_order_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"po_number" text NOT NULL,
	"facility_id" uuid NOT NULL,
	"medicine_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"unit_cost" numeric(12, 4) NOT NULL,
	"ordered_on" date NOT NULL,
	"expected_on" date NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	CONSTRAINT "purchase_order_po_number_unique" UNIQUE("po_number"),
	CONSTRAINT "purchase_order_quantity_positive" CHECK ("purchase_order"."quantity" > 0),
	CONSTRAINT "purchase_order_status_valid" CHECK ("purchase_order"."status" in ('confirmed','delayed','received','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "route" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "route_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"from_facility_id" uuid NOT NULL,
	"to_facility_id" uuid NOT NULL,
	"travel_hours" numeric(6, 2) NOT NULL,
	"transport_cost" numeric(10, 2) NOT NULL,
	"cold_chain_capable" boolean DEFAULT false NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"disruption_note" text,
	CONSTRAINT "route_pair" UNIQUE("from_facility_id","to_facility_id"),
	CONSTRAINT "route_distinct_ends" CHECK ("route"."from_facility_id" <> "route"."to_facility_id"),
	CONSTRAINT "route_travel_positive" CHECK ("route"."travel_hours" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"is_simulated" boolean DEFAULT false NOT NULL,
	CONSTRAINT "supplier_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "supplier_item" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "supplier_item_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"supplier_id" uuid NOT NULL,
	"medicine_id" uuid NOT NULL,
	"lead_time_days" integer NOT NULL,
	"unit_cost" numeric(12, 4) NOT NULL,
	CONSTRAINT "supplier_item_pair" UNIQUE("supplier_id","medicine_id"),
	CONSTRAINT "supplier_item_lead_positive" CHECK ("supplier_item"."lead_time_days" > 0)
);
--> statement-breakpoint
ALTER TABLE "facility" DROP CONSTRAINT "facility_type_valid";--> statement-breakpoint
ALTER TABLE "inventory_movement" DROP CONSTRAINT "inventory_movement_kind_valid";--> statement-breakpoint
ALTER TABLE "facility" ADD COLUMN "x_coord" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "facility" ADD COLUMN "y_coord" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "facility" ADD COLUMN "inventory_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "medicine" ADD COLUMN "substance" text NOT NULL;--> statement-breakpoint
ALTER TABLE "consumption_record" ADD CONSTRAINT "consumption_record_facility_id_facility_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consumption_record" ADD CONSTRAINT "consumption_record_medicine_id_medicine_id_fk" FOREIGN KEY ("medicine_id") REFERENCES "public"."medicine"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_facility_id_facility_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_medicine_id_medicine_id_fk" FOREIGN KEY ("medicine_id") REFERENCES "public"."medicine"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route" ADD CONSTRAINT "route_from_facility_id_facility_id_fk" FOREIGN KEY ("from_facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route" ADD CONSTRAINT "route_to_facility_id_facility_id_fk" FOREIGN KEY ("to_facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_item" ADD CONSTRAINT "supplier_item_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_item" ADD CONSTRAINT "supplier_item_medicine_id_medicine_id_fk" FOREIGN KEY ("medicine_id") REFERENCES "public"."medicine"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_order_pair" ON "purchase_order" USING btree ("facility_id","medicine_id");--> statement-breakpoint
ALTER TABLE "facility" ADD CONSTRAINT "facility_type_valid" CHECK ("facility"."type" in ('tertiary_hospital','district_hospital','sub_district_hospital','community_health_centre','primary_health_centre','regional_warehouse'));--> statement-breakpoint
ALTER TABLE "inventory_movement" ADD CONSTRAINT "inventory_movement_kind_valid" CHECK ("inventory_movement"."kind" in ('receipt','dispatch','adjustment','write_off','consumption'));