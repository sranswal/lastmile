CREATE TABLE "workspace_setting" (
	"workspace" text PRIMARY KEY NOT NULL,
	"currency" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_setting_workspace_valid" CHECK ("workspace_setting"."workspace" in ('operational','exploration')),
	CONSTRAINT "workspace_setting_currency_valid" CHECK ("workspace_setting"."currency" is null or "workspace_setting"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "facility" DROP CONSTRAINT "facility_code_unique";--> statement-breakpoint
ALTER TABLE "medicine" DROP CONSTRAINT "medicine_code_unique";--> statement-breakpoint
ALTER TABLE "supplier" DROP CONSTRAINT "supplier_code_unique";--> statement-breakpoint
ALTER TABLE "data_import" DROP CONSTRAINT "data_import_kind_valid";--> statement-breakpoint
ALTER TABLE "inventory_movement" DROP CONSTRAINT "inventory_movement_kind_valid";--> statement-breakpoint
ALTER TABLE "purchase_order" ALTER COLUMN "unit_cost" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "route" ALTER COLUMN "transport_cost" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_item" ALTER COLUMN "unit_cost" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "transfer_order" ALTER COLUMN "transport_cost" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "facility" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "medicine" ADD COLUMN "workspace" text;--> statement-breakpoint
ALTER TABLE "medicine" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier" ADD COLUMN "workspace" text;--> statement-breakpoint
ALTER TABLE "supplier" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_item" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Backfill: a medicine belongs to the workspace of the facilities whose records use it. A medicine
-- used by both workspaces cannot be split automatically, so the migration stops instead of guessing.
DO $$
DECLARE shared int;
BEGIN
  WITH uses AS (
    SELECT b.medicine_id, f.workspace FROM inventory_batch b JOIN facility f ON f.id = b.facility_id
    UNION SELECT c.medicine_id, f.workspace FROM consumption_record c JOIN facility f ON f.id = c.facility_id
    UNION SELECT p.medicine_id, f.workspace FROM purchase_order p JOIN facility f ON f.id = p.facility_id
    UNION SELECT t.medicine_id, t.workspace FROM transfer_order t
  )
  SELECT count(*) INTO shared FROM (SELECT medicine_id FROM uses GROUP BY medicine_id HAVING count(DISTINCT workspace) > 1) x;
  IF shared > 0 THEN
    RAISE EXCEPTION '% medicine(s) are used by both workspaces; split them before migrating', shared;
  END IF;
  UPDATE medicine m SET workspace = coalesce((
    SELECT f.workspace FROM inventory_batch b JOIN facility f ON f.id = b.facility_id WHERE b.medicine_id = m.id
    UNION SELECT f.workspace FROM consumption_record c JOIN facility f ON f.id = c.facility_id WHERE c.medicine_id = m.id
    UNION SELECT f.workspace FROM purchase_order p JOIN facility f ON f.id = p.facility_id WHERE p.medicine_id = m.id
    LIMIT 1), 'exploration');
  UPDATE supplier s SET workspace = coalesce((
    SELECT f.workspace FROM purchase_order p JOIN facility f ON f.id = p.facility_id WHERE p.supplier_id = s.id
    UNION SELECT m.workspace FROM supplier_item si JOIN medicine m ON m.id = si.medicine_id WHERE si.supplier_id = s.id
    LIMIT 1), CASE WHEN s.is_simulated THEN 'exploration' ELSE 'operational' END);
END $$;
--> statement-breakpoint
ALTER TABLE "medicine" ALTER COLUMN "workspace" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier" ALTER COLUMN "workspace" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD CONSTRAINT "workspace_setting_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facility" ADD CONSTRAINT "facility_workspace_code" UNIQUE("workspace","code");--> statement-breakpoint
ALTER TABLE "medicine" ADD CONSTRAINT "medicine_workspace_code" UNIQUE("workspace","code");--> statement-breakpoint
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_workspace_code" UNIQUE("workspace","code");--> statement-breakpoint
ALTER TABLE "consumption_record" ADD COLUMN "source" text DEFAULT 'import' NOT NULL;--> statement-breakpoint
-- The simulated network's history was generated together with matching stock movements.
UPDATE "consumption_record" c SET "source" = 'dispensing' FROM "facility" f WHERE f.id = c.facility_id AND f.is_simulated;--> statement-breakpoint
ALTER TABLE "consumption_record" ADD CONSTRAINT "consumption_source_valid" CHECK ("consumption_record"."source" in ('import','dispensing'));--> statement-breakpointALTER TABLE "data_import" ADD CONSTRAINT "data_import_kind_valid" CHECK ("data_import"."kind" in ('consumption','stock_count','facilities','medicines','suppliers','supplier_items','routes','opening_stock'));--> statement-breakpoint
ALTER TABLE "inventory_movement" ADD CONSTRAINT "inventory_movement_kind_valid" CHECK ("inventory_movement"."kind" in ('opening','receipt','dispatch','adjustment','write_off','consumption'));--> statement-breakpoint
ALTER TABLE "medicine" ADD CONSTRAINT "medicine_workspace_valid" CHECK ("medicine"."workspace" in ('operational','exploration'));--> statement-breakpoint
ALTER TABLE "route" ADD CONSTRAINT "route_cost_nonneg" CHECK ("route"."transport_cost" is null or "route"."transport_cost" >= 0);--> statement-breakpoint
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_workspace_valid" CHECK ("supplier"."workspace" in ('operational','exploration'));--> statement-breakpoint
ALTER TABLE "supplier_item" ADD CONSTRAINT "supplier_item_cost_nonneg" CHECK ("supplier_item"."unit_cost" is null or "supplier_item"."unit_cost" >= 0);--> statement-breakpoint
-- Workspace isolation in the database itself: records may only link master data from one workspace,
-- and a record's workspace never changes after it is created.
CREATE FUNCTION lastmile_workspace_guard() RETURNS trigger AS $$
DECLARE ws text; n int;
BEGIN
  IF TG_TABLE_NAME IN ('facility','medicine','supplier') THEN
    IF NEW.workspace IS DISTINCT FROM OLD.workspace THEN
      RAISE EXCEPTION '%.workspace cannot change', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME IN ('inventory_batch','consumption_record') THEN
    SELECT count(DISTINCT w) INTO n FROM (
      SELECT workspace AS w FROM facility WHERE id = NEW.facility_id
      UNION ALL SELECT workspace FROM medicine WHERE id = NEW.medicine_id) x;
  ELSIF TG_TABLE_NAME = 'supplier_item' THEN
    SELECT count(DISTINCT w) INTO n FROM (
      SELECT workspace AS w FROM supplier WHERE id = NEW.supplier_id
      UNION ALL SELECT workspace FROM medicine WHERE id = NEW.medicine_id) x;
  ELSIF TG_TABLE_NAME = 'route' THEN
    SELECT count(DISTINCT workspace) INTO n FROM facility WHERE id IN (NEW.from_facility_id, NEW.to_facility_id);
  ELSIF TG_TABLE_NAME = 'purchase_order' THEN
    SELECT count(DISTINCT w) INTO n FROM (
      SELECT workspace AS w FROM facility WHERE id = NEW.facility_id
      UNION ALL SELECT workspace FROM medicine WHERE id = NEW.medicine_id
      UNION ALL SELECT workspace FROM supplier WHERE id = NEW.supplier_id) x;
  ELSIF TG_TABLE_NAME = 'transfer_order' THEN
    SELECT count(DISTINCT w) INTO n FROM (
      SELECT NEW.workspace AS w
      UNION ALL SELECT workspace FROM facility WHERE id IN (NEW.donor_facility_id, NEW.recipient_facility_id)
      UNION ALL SELECT workspace FROM medicine WHERE id = NEW.medicine_id) x;
  END IF;
  IF n > 1 THEN
    RAISE EXCEPTION '% links records from different workspaces', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER facility_workspace_fixed BEFORE UPDATE ON facility FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER medicine_workspace_fixed BEFORE UPDATE ON medicine FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER supplier_workspace_fixed BEFORE UPDATE ON supplier FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER inventory_batch_same_workspace BEFORE INSERT OR UPDATE OF facility_id, medicine_id ON inventory_batch FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER consumption_record_same_workspace BEFORE INSERT OR UPDATE OF facility_id, medicine_id ON consumption_record FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER supplier_item_same_workspace BEFORE INSERT OR UPDATE OF supplier_id, medicine_id ON supplier_item FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER route_same_workspace BEFORE INSERT OR UPDATE OF from_facility_id, to_facility_id ON route FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER purchase_order_same_workspace BEFORE INSERT OR UPDATE OF facility_id, medicine_id, supplier_id ON purchase_order FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
CREATE TRIGGER transfer_order_same_workspace BEFORE INSERT OR UPDATE OF workspace, donor_facility_id, recipient_facility_id, medicine_id ON transfer_order FOR EACH ROW EXECUTE FUNCTION lastmile_workspace_guard();
--> statement-breakpoint
-- The simulated network's figures were generated without a currency. They are labelled USD so
-- amounts are never shown without a unit; this is a configured label for simulated data.
INSERT INTO workspace_setting (workspace, currency)
SELECT 'exploration', 'USD' WHERE EXISTS (SELECT 1 FROM facility WHERE workspace = 'exploration')
ON CONFLICT DO NOTHING;