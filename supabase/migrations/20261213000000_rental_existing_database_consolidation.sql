DO $role_check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_runtime') THEN
    RAISE EXCEPTION 'markethub_runtime role does not exist';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_schema_owner') THEN
    RAISE EXCEPTION 'markethub_schema_owner role does not exist';
  END IF;
END
$role_check$;

GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;

GRANT SELECT, INSERT, UPDATE ON TABLE
  marketplace.marketplace_rental_plans,
  marketplace.marketplace_rental_units,
  marketplace.marketplace_rental_assignments,
  marketplace.marketplace_rental_tenancies,
  marketplace.marketplace_rental_invoices,
  marketplace.marketplace_rental_payments,
  marketplace.marketplace_rental_maintenance,
  marketplace.marketplace_rental_notifications
TO markethub_runtime;

GRANT SELECT, INSERT, UPDATE ON TABLE
  marketplace.marketplace_admin_users,
  marketplace.marketplace_admin_sessions,
  marketplace.marketplace_audit_logs
TO markethub_runtime;

