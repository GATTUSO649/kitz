-- Correct the annual plan created by the original seller-portal default.
-- Preserve plan prices that an administrator has customized.
DO $rental_annual_default$
BEGIN
  IF to_regclass('marketplace.marketplace_rental_plans') IS NOT NULL THEN
    IF has_table_privilege(current_user, 'marketplace.marketplace_rental_plans', 'UPDATE') THEN
      UPDATE marketplace.marketplace_rental_plans
      SET annual_price_kes = monthly_price_kes * 12
      WHERE lower(code) = 'annual'
        AND name = 'Annual'
        AND monthly_price_kes = 500
        AND annual_price_kes = 5000
        AND listing_allowance = 500
        AND image_allowance = 8
        AND features = '["All premium features", "Dedicated support", "Advanced analytics"]'::jsonb
        AND description = 'Best value for long-term growth'
        AND recommended = false
        AND grace_period_days = 14
        AND sort_order = 2;
    END IF;
  END IF;
END
$rental_annual_default$;
