-- The inventory movement ledger is append-only: corrections are made with new entries.
CREATE FUNCTION inventory_movement_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movement is append-only (% not permitted)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER inventory_movement_no_update_delete
  BEFORE UPDATE OR DELETE ON inventory_movement
  FOR EACH ROW EXECUTE FUNCTION inventory_movement_immutable();
--> statement-breakpoint
CREATE TRIGGER inventory_movement_no_truncate
  BEFORE TRUNCATE ON inventory_movement
  FOR EACH STATEMENT EXECUTE FUNCTION inventory_movement_immutable();
