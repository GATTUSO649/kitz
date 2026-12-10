# MarketHub Migration Preflight Diagnosis

**Generated:** 2026-12-10  
**Scope:** Local repository/static validation only. No production SQL, migration, grant, approval, or database write was executed.

## Executive result

The supplied failing run is GitHub Actions run `48625764051`, job `149435934880`, run #6 on commit prefix `432a0c4`. The excerpt confirms preflight-only mode, a masked preflight URL, matching owner/project references, and a completed **Read Supabase migration ledger** step. The failed step is **Validate migration inventory and explicit Marketplace allowlist**, with annotation `Process completed with exit code 1`. That step executes `migration-audit.mjs --ledger ...` followed by `marketplace-migration-manifest.mjs --ledger ...` under `bash -e`. The supplied log omits stderr and both commands' stdout is redirected to runner-temp files, so it does not establish which command returned 1. The shared GitHub view requires sign-in for the actual step logs/artifact.

The local environment lacks `MARKETHUB_PREFLIGHT_DATABASE_URL`, `MARKETHUB_SUPABASE_PROJECT_REF`, and `MARKETHUB_OWNER_CONFIRMED_PROJECT_REF`. The workflow environment has them, but its ledger contents/artifact were not provided. Therefore the remote ledger, actual applied/pending sets, and remote object/permission state are **unknown**.

The local static audit succeeds with a warning; the manifest validator succeeds only when run without a ledger. Those results do not prove the workflow should pass. The manifest contains four entries marked `executionStatus: pending`; in the workflow, ledger data activates checks that can reject them. If a local ID is remote-applied, the manifest is inconsistent; if it is remote-pending, review/approval rules apply.

**Conclusion on exact failure:** confirmed failing step, successful prior ledger-read step, masked preflight configuration, matching project references, and exit code. The exact internal error and which of the two commands returned 1 are not present in the supplied run excerpt. The strongest local manifest defect is migration `20261210180000`: pending/unreviewed/unapproved permission-changing SQL lacks an approved `destructiveApproval` reference. This is a deterministic failure if that ID is ledger-pending. If it is remote-applied, the manifest's pending execution status is instead inconsistent. The older entries have analogous approval/review gaps, and pending dependencies can also fail. The remote ledger/run artifact is required to determine the actual branch. The static audit itself passed locally without a ledger, so it cannot be identified as the actual failing command from current evidence.

## Files discovered

- `platform/scripts/marketplace-migration-manifest.mjs`
- `platform/scripts/migration-audit.mjs`
- `platform/scripts/database-preflight.mjs`
- `platform/scripts/write-preflight-manifest.mjs`
- `platform/scripts/compare-migration-plan.mjs`
- `platform/migrations/marketplace-manifest.json`
- `.github/workflows/markethub-preflight.yml`
- `.github/workflows/markethub-release.yml`
- 28 root SQL migration files were discovered by the static audit. The Marketplace-qualified migration inventory is included in `migration-audit.md`.

## Four migration checks

| ID | File exists | SHA-256 matches manifest | Local target/effect | Dependencies | Local manifest state | Remote state |
|---|---|---|---|---|---|---|
| `20261121000001` | Yes | Yes: `E89D7BC431099CBF27793C69216310C43B43D39983B0C8A4BB1DC92C997A8071` | Marketplace only; creates 7 tables, adds `marketplace_products.shop_id`, 16 indexes, 11 constraints/FKs | None | pending review, approval, execution | Unknown |
| `20261203120000` | Yes | Yes: `42B118B28614B74A206311DF9C9026F0CC536C5BEB0ABB585783435A0042D55B` | Marketplace only; creates 7 rental tables, 15 indexes, 17 constraints/FKs | `20261121000001` | reviewed, approval pending, execution pending | Unknown |
| `20261208120000` | Yes | Yes: `B91D1F24BD24D548A669609F59D428D07D839E79A9CA506AB61F03331051FBEE` | Marketplace only; schema USAGE plus SELECT/INSERT/UPDATE on seven rental tables | `20261203120000` | pending review, approval, execution | Unknown |
| `20261210180000` | Yes | Yes: `FFF0342B3B942B92644ECAA35F4A6279568681BDA265FBB723650A802BBA33F7` | Marketplace only; payment SELECT/INSERT/UPDATE; DELETE on admin sessions, product access, product images, seller sessions | None | pending review, approval, execution; separate permission approval pending | Unknown |

No local dependency is unknown, forward, or cyclic. The dependency chain among the three older migrations is ordered, but its upstream review/approval states block a ledger-pending downstream release until reconciled. The new core-access repair is independent in the manifest.

SQL files establish intended definitions only. Whether their tables, columns, constraints, indexes, or grants currently exist in Supabase cannot be certified without the dedicated preflight connection and ledger. Do not equate `executionStatus: pending` with proof a migration is unapplied.

## Why validation can fail

The workflow first runs an audit without a ledger, then reads the ledger with the dedicated read-only preflight URL, then reruns the audit and manifest validator with that ledger:

- `.github/workflows/markethub-preflight.yml` invokes the ledger-aware audit and manifest validator in its “Validate migration inventory and explicit Marketplace allowlist” step.
- `platform/scripts/marketplace-migration-manifest.mjs` computes pending IDs as local ledger versions minus remote versions. At lines 56-57 it requires pending migrations to be reviewed and approved. At line 116, pending `GRANT`/`REVOKE` migrations require a separate approved `destructiveApproval.reference`. At line 137, a pending migration whose pending dependency is not reviewed and approved is rejected. At line 161, every pending ledger ID must be explicitly approved.
- At line 65, a ledger ID already present remotely while its manifest says `executionStatus: pending` is rejected as a reconciliation inconsistency.
- `platform/scripts/migration-audit.mjs` reports the missing root Marketplace baseline as a warning when no strict ledger is supplied (line 209); it does not by itself make the local no-ledger audit fail. With a ledger, remote-only versions trigger an error at line 223. Strict mode also blocks non-Marketplace or risky pending SQL (lines 231-234).

A validator simulation treating all four local IDs as pending produced these exact errors:

```text
Manifest entry 1 has not passed review.
Manifest entry 1 has not been explicitly approved.
Manifest entry 2 has not been explicitly approved.
Manifest entry 3 has not passed review.
Manifest entry 3 has not been explicitly approved.
Manifest entry 3 contains risky or data-changing operations without explicit approval reference: data/permission change.
Manifest entry 4 has not passed review.
Manifest entry 4 has not been explicitly approved.
Manifest entry 4 contains risky or data-changing operations without explicit approval reference: data/permission change.
Migration 20261203120000 depends on migration 20261121000001 that is not reviewed and approved.
Migration 20261208120000 depends on migration 20261203120000 that is not reviewed and approved.
Pending migration 20261121000001 is not explicitly approved in the MarketHub manifest.
Pending migration 20261203120000 is not explicitly approved in the MarketHub manifest.
Pending migration 20261208120000 is not explicitly approved in the MarketHub manifest.
Pending migration 20261210180000 is not explicitly approved in the MarketHub manifest.
```

This is a **conditional simulation**, not the failed workflow's confirmed output. If all four IDs were already remote-applied, the validator instead reports each entry as still pending in the manifest despite existing in the remote ledger. The actual branch cannot be selected without the ledger.

## Local audit and manifest results

- Static `node scripts/migration-audit.mjs`: no static blockers; warning that Supabase migration history does not define the Marketplace schema baseline for 25 of the 39 declared tables. This is a history-coverage warning, not proof those live tables are absent.
- Ledger-free `node scripts/marketplace-migration-manifest.mjs`: valid locally; this validates files/checksums only and has no remote ledger context.
- Workflow’s read-only ledger and database preflight stages were not reproducible locally because `MARKETHUB_PREFLIGHT_DATABASE_URL` and owner-confirmed project reference settings are absent.
- GitHub Actions run details were unavailable (HTTP 403); thus no exact failed step log was available.

## Recommended next checks

1. Run **MarketHub migration preflight** from `main` for the intended target using the protected `markethub-<target>-preflight` environment. Confirm its dedicated read-only URL, CA, and independently owner-confirmed Supabase project reference are configured.
2. Download its `migration-ledger`/manifest validation and preflight artifacts. For each of the four IDs, compare the local and remote ledger columns; do not infer applied state from the manifest.
3. Have the database owner reconcile actual table/column/FK/index/grant presence against each migration before updating review or execution metadata. Preserve the existing migration-control gates.
4. Review the permission repair as a separate Marketplace-only change. It remains pending and unapproved; this investigation did not approve or apply it.
5. Do not proceed to release until the ledger, manifest, live catalog, target identity, backup/restore evidence, and protected environment approvals agree. The current static baseline warning independently means production migration/deployment remains blocked pending reconciliation.

## Safety record

No SQL was run against production. No database URL, password, certificate, or secret was included. No migration manifest status, approval, execution status, permission, Kitz object, or `public` object was changed by this investigation. The four diagnostics artifacts are local analysis only; the manifest and migration files remain unchanged.
