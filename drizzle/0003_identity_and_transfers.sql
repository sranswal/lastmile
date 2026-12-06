CREATE TABLE "app_user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"firebase_uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sign_in_at" timestamp with time zone,
	CONSTRAINT "app_user_firebase_uid_unique" UNIQUE("firebase_uid"),
	CONSTRAINT "app_user_status_valid" CHECK ("app_user"."status" in ('active','disabled'))
);
--> statement-breakpoint
CREATE TABLE "audit_event" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_event_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_user_id" uuid,
	"actor_label" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"workspace" text,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"workspace" text NOT NULL,
	"role" text NOT NULL,
	"facility_id" uuid,
	"token_hash" text NOT NULL,
	"invited_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitation_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitation_role_valid" CHECK ("invitation"."role" in ('network_administrator','facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst')),
	CONSTRAINT "invitation_scope_consistent" CHECK (("invitation"."role" = 'network_administrator') = ("invitation"."facility_id" is null))
);
--> statement-breakpoint
CREATE TABLE "membership" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "membership_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"workspace" text NOT NULL,
	"role" text NOT NULL,
	"facility_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_grant" UNIQUE NULLS NOT DISTINCT("user_id","workspace","role","facility_id"),
	CONSTRAINT "membership_role_valid" CHECK ("membership"."role" in ('network_administrator','facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst')),
	CONSTRAINT "membership_workspace_valid" CHECK ("membership"."workspace" in ('operational','exploration')),
	CONSTRAINT "membership_scope_consistent" CHECK (("membership"."role" = 'network_administrator') = ("membership"."facility_id" is null))
);
--> statement-breakpoint
CREATE TABLE "transfer_line" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transfer_line_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"transfer_id" uuid NOT NULL,
	"donor_batch_id" bigint NOT NULL,
	"batch_number" text NOT NULL,
	"expiry_date" date NOT NULL,
	"unit_cost" numeric(12, 4),
	"quantity" integer NOT NULL,
	"reservation_id" bigint,
	"dispatched_quantity" integer DEFAULT 0 NOT NULL,
	"received_quantity" integer DEFAULT 0 NOT NULL,
	"lost_quantity" integer DEFAULT 0 NOT NULL,
	"recipient_batch_id" bigint,
	CONSTRAINT "transfer_line_quantity_positive" CHECK ("transfer_line"."quantity" > 0),
	CONSTRAINT "transfer_line_counts_nonneg" CHECK ("transfer_line"."dispatched_quantity" >= 0 and "transfer_line"."received_quantity" >= 0 and "transfer_line"."lost_quantity" >= 0),
	CONSTRAINT "transfer_line_dispatched_within_plan" CHECK ("transfer_line"."dispatched_quantity" <= "transfer_line"."quantity"),
	CONSTRAINT "transfer_line_conserved" CHECK ("transfer_line"."received_quantity" + "transfer_line"."lost_quantity" <= "transfer_line"."dispatched_quantity")
);
--> statement-breakpoint
CREATE TABLE "transfer_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "transfer_order_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"workspace" text NOT NULL,
	"medicine_id" uuid NOT NULL,
	"donor_facility_id" uuid NOT NULL,
	"recipient_facility_id" uuid NOT NULL,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"quantity" integer NOT NULL,
	"transit_hours" numeric(6, 2) NOT NULL,
	"transport_cost" numeric(10, 2) NOT NULL,
	"expected_arrival" timestamp with time zone NOT NULL,
	"outcome" text NOT NULL,
	"proposal" jsonb NOT NULL,
	"policy_version" text NOT NULL,
	"proposed_by" uuid NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"dispatched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_order_status_valid" CHECK ("transfer_order"."status" in ('pending_approval','reserved','dispatched','in_transit','delivered','reconciled','rejected','cancelled')),
	CONSTRAINT "transfer_order_quantity_positive" CHECK ("transfer_order"."quantity" > 0),
	CONSTRAINT "transfer_order_distinct_facilities" CHECK ("transfer_order"."donor_facility_id" <> "transfer_order"."recipient_facility_id")
);
--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_user_id_app_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_facility_id_facility_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_invited_by_app_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_accepted_by_app_user_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_facility_id_facility_id_fk" FOREIGN KEY ("facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_line" ADD CONSTRAINT "transfer_line_transfer_id_transfer_order_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."transfer_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_line" ADD CONSTRAINT "transfer_line_donor_batch_id_inventory_batch_id_fk" FOREIGN KEY ("donor_batch_id") REFERENCES "public"."inventory_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_line" ADD CONSTRAINT "transfer_line_reservation_id_reservation_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_line" ADD CONSTRAINT "transfer_line_recipient_batch_id_inventory_batch_id_fk" FOREIGN KEY ("recipient_batch_id") REFERENCES "public"."inventory_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_order" ADD CONSTRAINT "transfer_order_medicine_id_medicine_id_fk" FOREIGN KEY ("medicine_id") REFERENCES "public"."medicine"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_order" ADD CONSTRAINT "transfer_order_donor_facility_id_facility_id_fk" FOREIGN KEY ("donor_facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_order" ADD CONSTRAINT "transfer_order_recipient_facility_id_facility_id_fk" FOREIGN KEY ("recipient_facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_order" ADD CONSTRAINT "transfer_order_proposed_by_app_user_id_fk" FOREIGN KEY ("proposed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_order" ADD CONSTRAINT "transfer_order_decided_by_app_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_event_entity" ON "audit_event" USING btree ("entity_type","entity_id","id");--> statement-breakpoint
CREATE INDEX "audit_event_at" ON "audit_event" USING btree ("at");--> statement-breakpoint
CREATE INDEX "membership_user" ON "membership" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transfer_line_transfer" ON "transfer_line" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "transfer_order_status" ON "transfer_order" USING btree ("workspace","status");--> statement-breakpoint
CREATE INDEX "transfer_order_recipient" ON "transfer_order" USING btree ("recipient_facility_id","medicine_id");