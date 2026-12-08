# MarketHub Migration Reconciliation

**Status: Applied history is identifiable; manifest reconciliation is pending owner review. No migration was executed, re-recorded, deleted, or re-hashed during this task.**

## Evidence collected read-only

- Root Supabase migration files: 24. Remote `supabase_migrations.schema_migrations` rows: 24. Local/remote migration IDs match exactly; no local-only or remote-only IDs were reported.
- The remote ledger records `20261108000000` (`seller_terms_acceptance`, 1 statement), `20261121000001` (`marketplace_shop_rental`, 35 statements), and `20261122000001` (`marketplace_shop_application_lifecycle`, 4 statements).
- Historical read-only evidence reported 32 application tables plus `__drizzle_migrations` and 35 matching FK relationships at that inspection time. The current Drizzle source declares 39 application tables, including seven rental tables. The live catalog, ownership, and FK state have not been reverified against this current source; do not rely on the historical count for release.
- The Drizzle ledger contains seven rows. Every row hash matches local Drizzle migration `0000` through `0006`.

## Discrepancies

| Local artifact | Remote evidence | Live schema relationship | Safe conclusion |
|---|---|---|---|
| `0007_seller_terms_acceptance.sql` adds `marketplace_seller_accounts.terms_accepted_at` | Root migration `20261108000000` is recorded | Column is present | Do not replay `0007`; retain both histories as currently recorded and let owner reconcile Drizzle bookkeeping provenance |
| `0008_black_wither.sql` creates rental plans, applications, subscriptions, shops, activation tokens, and history | Root migration `20261121000001` is recorded with 35 statements | Objects are present | Do not replay the Drizzle baseline |
| `0009_hard_vulture.sql` adds `marketplace_products.shop_id` and its FK | Root shop-rental migration is recorded | Column/FK are present | Do not replay `0009` |
| `0010_needy_dormammu.sql` adds shop categories and `marketplace_shops.category_id` | Root shop-rental migration is recorded | Table/column/FK/indexes are present | Do not replay `0010` |
| Manifest entry `20261121000001` | Remote ledger records this version | Current root SQL differs from the manifest digest | Manifest marks an already-recorded migration `pending`; its stored digest `A976236E35A0D9BE968F46B455D44047F7C6D6FAE1059401FA90930A5973C1B0` does not match local root SQL digest `E89D7BC431099CBF27793C69216310C43B43D39983B0C8A4BB1DC92C997A8071` |
| Root migration `20261122000001` | Remote ledger records this version | Lifecycle status constraint/state matches the expected model | It is absent from the Marketplace manifest |

The observed root migration records and live schema are evidence that these changes are represented/applied; the local Drizzle ledger is a separate history and is not authoritative evidence to replay them. The 20261121000001 checksum mismatch means the exact reviewed SQL provenance is not reconciled. The 20261122000001 manifest omission also needs owner review. Do not change either manifest entry to `applied` until the owner verifies the original release artifact/commit and records valid execution evidence.

## Owner reconciliation actions

1. Preserve the remote Supabase ledger and all existing rows.
2. Compare the remote ledger `name`/`statements` fields, approved release artifact, original Git commit, reviewed migration SQL, and live schema definitions for both 20261121 and 20261122.
3. Establish why the current 20261121 SQL digest differs from its manifest digest. Do not replace the checksum with the current digest unless the reviewed/applied SQL is proven to be that exact file.
4. Add 20261122 to the manifest only after its SQL, checksum, approval, dependencies, and execution evidence are independently reviewed.
5. Reconcile Drizzle migrations 0007–0010 as source-generation history only. Do not insert or edit rows in `marketplace.__drizzle_migrations`; the protected workflow does not use this ledger for root Supabase execution.
6. Run the approved read-only preflight against the owner-confirmed target and backup before deciding whether any new migration is needed. The current schema/ledger evidence indicates no baseline replay is needed.
