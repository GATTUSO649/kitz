# MarketHub Migration Reconciliation

**Status: Manifest reconciled to recovered run 48643068320 ledger snapshot. Production catalog and per-migration execution completeness remain subject to a fresh protected read-only preflight.**

## Recovered migration history

The run summary on commit `f1450e38e70a66bcea2e5f32901be6667fc2e4b0` reported 28 local versions, 28 remote versions, zero pending versions, zero remote-only versions, and zero migration-plan problems. It produced artifact `markethub-migration-preflight-evidence-48643068320` with digest `sha256:bb1fae936801c64873eb41c9b843972c8f733e592ae95ccb47148c1994ab9570`.

The local Supabase migration inventory also contains 28 uniquely versioned files. The recovered aggregate counts, together with zero pending and zero remote-only versions, reconcile the local and remote version sets. The six Marketplace manifest entries now have `executionStatus: "applied"`, verified local SHA-256 values, explicit `owner: "marketplace"`, and dependencies preserved. The detailed artifact payload was not downloaded in this workspace; do not infer per-row execution timestamps, remote SQL checksums, statement status, actor, or partial-application state from the summary alone.

| ID | Root Supabase migration | Local SHA-256 | Dependency |
|---|---|---|---|
| `20261108000000` | `20261108000000_seller_terms_acceptance.sql` | `0B543E8A91033D369813E0C6571F4B7F471B0F92F445CB032715973375ECA84A` | None |
| `20261121000001` | `20261121000001_marketplace_shop_rental.sql` | `E89D7BC431099CBF27793C69216310C43B43D39983B0C8A4BB1DC92C997A8071` | None |
| `20261122000001` | `20261122000001_marketplace_shop_application_lifecycle.sql` | `426E35B26718B27E8C6033F42E90FCEC33AC4EE91CFCADDC110863DC6DEBE367` | `20261121000001` |
| `20261203120000` | `20261203120000_rental_schema_completion.sql` | `42B118B28614B74A206311DF9C9026F0CC536C5BEB0ABB585783435A0042D55B` | `20261121000001` |
| `20261208120000` | `20261208120000_marketplace_rental_runtime_grants.sql` | `B91D1F24BD24D548A669609F59D428D07D839E79A9CA506AB61F03331051FBEE` | `20261203120000` |
| `20261210180000` | `20261210180000_marketplace_runtime_access_repair.sql` | `FFF0342B3B942B92644ECAA35F4A6279568681BDA265FBB723650A802BBA33F7` | None |

The checksums above are produced by the manifest validator, which normalizes CRLF to LF. The files are unchanged. Manifest review, approval, and destructive approval fields remain pending unless independently supported by verifiable evidence.

## Schema ownership and audit

`platform/server/src/database/schema.ts` defines 39 Marketplace tables. The current Drizzle snapshot and 13-entry Drizzle history contain exactly one historical table-creation source for each table, with no duplicate creation origins. The audit now emits a per-table inventory with columns/types/defaults/nullability, primary keys, foreign keys, indexes, unique/check constraints, RLS/policies, source snapshot, and creation migration.

Root Supabase history creates 14 of these tables; the remaining 25 have local historical Drizzle creation provenance. Drizzle execution commands are blocked and must not be used to replay them. This explains the root-history coverage difference; it does not prove production objects exist. The production preflight must compare the catalog against the full schema snapshot, including column definitions, keys, constraints, indexes, RLS/policies, ownership, and permissions.

## Lifecycle migration safety

`20261122000001` drops only the former application-status check constraint, changes `pending` to `submitted` and `declined` to `rejected`, and installs the expanded check. It does not drop application tables or foreign keys. Rollback is unsafe after new lifecycle statuses can be written; recovery requires a verified backup and owner-reviewed row-aware procedure. Its separate destructive/data-change approval remains pending and must not be fabricated.

## Remaining release gates

- Download and retain the evidence artifact in an authenticated, protected review context; inspect raw ledger output and diagnostic reports for per-ID metadata.
- Run a fresh production preflight against the independently owner-confirmed project with the dedicated read-only role. The preflight must verify live schema objects, exact column definitions, ownership, RLS/policies, runtime permissions, and unchanged Kitz `public` fingerprint.
- Obtain verifiable review/approval references, including the separate approval for `20261122000001` and permission changes.
- Do not deploy or execute migrations until those gates pass. With the recovered ledger snapshot showing zero pending versions, a correctly protected release should take the no-op path and execute no SQL.# MarketHub Migration Reconciliation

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
