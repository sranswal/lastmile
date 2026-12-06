ALTER TABLE "purchase_order" DROP CONSTRAINT "purchase_order_status_valid";--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "requested_by" uuid;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "received_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "recommendation" jsonb;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_requested_by_app_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_confirmed_by_app_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_received_within_quantity" CHECK ("purchase_order"."received_quantity" >= 0 and "purchase_order"."received_quantity" <= "purchase_order"."quantity");--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_status_valid" CHECK ("purchase_order"."status" in ('requested','confirmed','delayed','received','cancelled'));