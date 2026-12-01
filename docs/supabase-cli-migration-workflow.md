# Supabase CLI migration workflow

> **Historical status:** Earlier ledger and schema observations are intentionally not published here. Verify the current target and migration inventory through the protected GitHub release environments; do not rely on stale local snapshots as evidence of production state.

## Authority and ownership

Supabase CLI is the authoritative remote migration executor. Drizzle remains the application ORM and schema/type source and is used for `db:generate`; normal Drizzle migration execution is blocked by `npm run db:migrate`.

The application does not execute migrations at startup or in deployment automation. Production migration deployment is an explicit release command.

## Prepared migrations

Migration SQL remains in the Drizzle and Supabase migration directories. The detailed migration inventory, checksums, and deployed ledger state are available only in the protected release environment. No compatibility edits were made. Drizzle's `--> statement-breakpoint` comments are valid SQL comments and are preserved.

## Baseline reconciliation

Do not assume any baseline or migration has been applied. Verify the current target through the protected release preflight; do not publish or rely on historical object totals.

Before reconciliation, link the project and run the read-only verification workflow with verified TLS credentials.

```powershell
$env:SUPABASE_ACCESS_TOKEN = "<user-scoped-access-token>"
npx supabase link --project-ref "$MARKETHUB_SUPABASE_PROJECT_REF"
npm run db:supabase:check
```

Do not place the access token or database password in repository files. The database password can be supplied interactively to a remote CLI command when prompted.

Only after baseline object verification and owner approval, mark the baseline as already applied without executing its SQL:

After linking the project, the exact CLI spelling is:

```powershell
npx supabase migration repair --status applied --remote <reviewed-baseline-version>
```

Confirm that the approved baseline is the only repair and that the remote ledger matches the reviewed plan.

## Dry-run and deployment approval

Run these read-only or non-mutating checks:

```powershell
npx supabase --version
npx supabase status
npx supabase migration list
npm run db:supabase:dry-run -- --remote
npx supabase migration list --remote
```

After a database owner reviews the migration plan and explicitly approves production deployment, stop release automation and run:

```powershell
npx supabase db push --remote="$MARKETHUB_SUPABASE_PROJECT_REF"
```

If the CLI requires the database password, enter it interactively rather than storing it.

Do not run `db reset`, unreviewed `migration repair`, or `drizzle-kit push`. Do not run `npm run db:migrate`; it is intentionally blocked.

## Post-deployment verification

```powershell
npx supabase migration list --remote
npm run db:supabase:check
npm run db:supabase:register-baseline
npm run typecheck
npm run build
npm run test
```

`npm run db:supabase:register-baseline` is restricted to the existing Drizzle baseline tracker and only runs if the verified baseline is correct. It does not execute or alter migration SQL.

Verify the approved migration set is recorded once, the expected schema contract remains satisfied, RLS and grants match the reviewed plan, and application read/write smoke tests pass. A database owner must review effects on the Supabase Data API, Realtime, and runtime-role grants before deployment.

## Future migrations

1. Change Drizzle schema definitions.
2. Run `npm run db:generate`.
3. Review the generated SQL and verify it against schema snapshots.
4. Assign one new timestamped Supabase migration file whose SQL is reviewed from the Drizzle output.
5. Run local and dry-run validation.
6. Obtain release approval before remote push.
7. Do not add execution to application startup or Render deploy hooks.
