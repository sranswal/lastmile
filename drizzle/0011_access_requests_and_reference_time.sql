CREATE TABLE "access_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"workspace" text NOT NULL,
	"display_name" text NOT NULL,
	"organization" text NOT NULL,
	"facility_note" text,
	"requested_role" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"decision_note" text,
	"granted_role" text,
	"granted_facility_id" uuid,
	CONSTRAINT "access_request_workspace_valid" CHECK ("access_request"."workspace" in ('operational','exploration')),
	CONSTRAINT "access_request_status_valid" CHECK ("access_request"."status" in ('pending','approved','rejected','withdrawn')),
	CONSTRAINT "access_request_requested_role_valid" CHECK ("access_request"."requested_role" in ('facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst','unsure')),
	CONSTRAINT "access_request_text_bounds" CHECK (length("access_request"."display_name") between 1 and 120 and length("access_request"."organization") between 1 and 160 and length("access_request"."reason") between 1 and 1000 and ("access_request"."facility_note" is null or length("access_request"."facility_note") <= 160) and ("access_request"."decision_note" is null or length("access_request"."decision_note") <= 500)),
	CONSTRAINT "access_request_decision_consistent" CHECK (("access_request"."status" = 'pending') = ("access_request"."decided_at" is null)),
	CONSTRAINT "access_request_grant_consistent" CHECK (("access_request"."status" = 'approved') = ("access_request"."granted_role" is not null) and ("access_request"."granted_role" is null or ("access_request"."granted_role" in ('facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst') and "access_request"."granted_facility_id" is not null)))
);
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN "reference_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN "dataset" jsonb;--> statement-breakpoint
ALTER TABLE "access_request" ADD CONSTRAINT "access_request_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_request" ADD CONSTRAINT "access_request_decided_by_app_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_request" ADD CONSTRAINT "access_request_granted_facility_id_facility_id_fk" FOREIGN KEY ("granted_facility_id") REFERENCES "public"."facility"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "access_request_user" ON "access_request" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "access_request_queue" ON "access_request" USING btree ("workspace","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "access_request_one_pending" ON "access_request" USING btree ("user_id","workspace") WHERE "access_request"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD CONSTRAINT "workspace_setting_synthetic_only_exploration" CHECK (("workspace_setting"."reference_at" is null and "workspace_setting"."dataset" is null) or "workspace_setting"."workspace" = 'exploration');--> statement-breakpoint
-- A granted facility must belong to the request's workspace, and a decided request is final.
CREATE FUNCTION access_request_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'access_request rows cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'a decided access request cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.workspace IS DISTINCT FROM OLD.workspace
     OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'access_request identity fields cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.granted_facility_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM facility WHERE id = NEW.granted_facility_id AND workspace = NEW.workspace) THEN
    RAISE EXCEPTION 'access_request links records from different workspaces' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER access_request_guarded BEFORE INSERT OR UPDATE OR DELETE ON access_request
  FOR EACH ROW EXECUTE FUNCTION access_request_guard();
