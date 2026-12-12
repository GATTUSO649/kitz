import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  archiveReportFromPgRestoreList,
  resolveBackupMode,
  resolveDerivedBackupTarget,
  resolveDerivedPostgresMajor,
  redactPostgresSecrets,
  safeBackupArchiveName,
  validateRestoreTarget,
  isInterruptedBackup,
  backupAttemptSucceeded,
  validateArchiveForRestore,
} from './markethub-postgres-backup.mjs'
import {
  resolvePostgresTlsConfiguration,
  selectBackupDatabaseUrl,
  selectBackupConnectionCandidates,
  parsePgDumpMajorVersion,
  validateBackupClientCompatibility,
  supportsSslRootCertSystem,
  validateBackupRole,
  validateBackupRoleName,
  validatePostgresServiceTls,
  parsePgRestoreToc,
  validateBackupArchiveContents,
  createPrivateDirectory,
  windowsAclArguments,
  writePrivateFile,
} from './postgres-tls-config.mjs'
import {
  buildPgDumpArguments,
  buildSelectiveRestoreList,
  classifyArchiveSchemas,
  validateArchiveSha256,
  validateRestoreTargetHasNoApplicationTables,
  validateRestoreTargetIdentity,
  resolveRestoreConnectionTarget,
  isRestoreRequiredSupabaseHelper,
  isSupabaseManagedFunctionSignature,
} from './postgres-recovery-policy.mjs'
import { restoreIdentityMatchesExpected, restoreVerificationPassed, verifyRestoreRuntimeRoles } from './markethub-recovery-verification.mjs'

const caFile = path.resolve('certs/markethub-supabase-ca.pem')

test('R2 success metadata requires manifest evidence verification and actual archive identity', () => {
  const source = fs.readFileSync(new URL('./cloudflare-r2.mjs', import.meta.url), 'utf8')
  assert.ok(source.includes("manifest.evidenceVerification ="))
  assert.ok(source.includes("actualArchiveSizeBytes") && source.includes("actualArchiveSha256"))
  assert.ok(source.includes("lacks verified evidence metadata"))
})

test('successful backup writes its final manifest exactly once after R2 metadata', () => {
  const source = fs.readFileSync(new URL('./markethub-postgres-backup.mjs', import.meta.url), 'utf8')
  const reportStart = source.indexOf('const report = {', source.indexOf('archiveContents ='))
  const successSlice = source.slice(reportStart, source.indexOf('const errorText =', reportStart))
  assert.equal((successSlice.match(/writePrivateFile\(finalManifestPath/g) ?? []).length, 1)
  assert.ok(successSlice.indexOf('uploadVerifiedBackup') < successSlice.indexOf('writePrivateFile(finalManifestPath'))
})

test('application-only backup selects public and marketplace schemas', () => {
  const args = buildPgDumpArguments('application-only', ['public', 'marketplace'])
  assert.ok(args.includes('--schema=public'))
  assert.ok(args.includes('--schema=marketplace'))
  assert.equal(buildPgDumpArguments('full-database').some((arg) => arg.startsWith('--schema=')), false)
})

test('MarketHub backup defaults to a full shared-database archive', () => {
  assert.equal(resolveBackupMode(), 'full-database')
  assert.deepEqual(buildPgDumpArguments(resolveBackupMode()), buildPgDumpArguments('full-database'))
  assert.throws(() => resolveBackupMode('unknown'), /Unsupported --backup-mode/)
})

test('archive schema classification distinguishes application, managed, and other schemas', () => {
  const classified = classifyArchiveSchemas(['public','marketplace','auth','storage','drizzle','vault'])
  assert.deepEqual(classified.applicationSchemas, ['public','marketplace'])
  assert.deepEqual(classified.supabaseManagedSchemas, ['auth','storage','vault'])
  assert.deepEqual(classified.otherSchemas, ['drizzle'])
})

test('selective restore allowlist excludes Supabase managed schemas and includes monitoring data', () => {
  const listing = `35; 2615 16494 SCHEMA - auth supabase_admin
64; 2615 19002 SCHEMA - marketplace postgres
415; 1259 18453 TABLE public monitoring_events postgres
5846; 0 18074 TABLE DATA public monitoring_events postgres
5933; 1259 19153 TABLE marketplace marketplace_products postgres
5934; 0 19340 TABLE DATA marketplace marketplace_products postgres
5077; 2606 18462 CONSTRAINT public monitoring_events monitoring_events_pkey postgres
5071; 1259 18465 INDEX public monitoring_events_occurred_idx postgres
559; 1255 16540 FUNCTION public rls_auto_enable() postgres
560; 1255 16541 FUNCTION public grant_pg_net_access() postgres
`
  const plan = buildSelectiveRestoreList(listing)
  assert.match(plan.listText, /TABLE DATA public monitoring_events/)
  assert.match(plan.listText, /TABLE marketplace marketplace_products/)
  assert.doesNotMatch(plan.listText, /SCHEMA - auth|FUNCTION public rls_auto_enable|FUNCTION public grant_pg_net_access/)
  assert.equal(isSupabaseManagedFunctionSignature('public.rls_auto_enable()'), true)
})

test('selective restore includes only the explicitly required rls_auto_enable helper', () => {
  const listing = `5846; 0 18074 TABLE DATA public monitoring_events postgres
5934; 0 19340 TABLE DATA marketplace marketplace_products postgres
559; 1255 16540 FUNCTION public rls_auto_enable() postgres
560; 1255 16541 FUNCTION public grant_pg_net_access() postgres
`
  for (const signature of ['rls_auto_enable()', 'public.rls_auto_enable()']) {
    assert.equal(isRestoreRequiredSupabaseHelper(signature), true)
    const plan = buildSelectiveRestoreList(listing, { applicationFunctions: [signature, 'public.grant_pg_net_access()'] })
    assert.match(plan.listText, /FUNCTION public rls_auto_enable/)
    assert.doesNotMatch(plan.listText, /FUNCTION public grant_pg_net_access/)
  }
  assert.equal(isRestoreRequiredSupabaseHelper('public.grant_pg_net_access()'), false)
})

test('restore direct host resolves to pooler connection with project-qualified username', () => {
  const directUrl = new URL('postgresql://postgres:password@db.restoreproject123.supabase.co:5432/postgres')
  const resolved = resolveRestoreConnectionTarget({
    restoreUrl: directUrl,
    confirmedRestoreHost: 'db.restoreproject123.supabase.co',
    poolerHost: 'aws-0-eu-west-1.pooler.supabase.com',
  })
  assert.equal(resolved.connectionHost, 'aws-0-eu-west-1.pooler.supabase.com')
  assert.equal(resolved.connectionUsername, 'postgres.restoreproject123')
  assert.equal(resolved.projectRef, 'restoreproject123')
  assert.equal(resolved.connectionUrl.hostname, 'aws-0-eu-west-1.pooler.supabase.com')
})

test('restore pooler resolution rejects mismatched direct host and external pooler', () => {
  const directUrl = new URL('postgresql://postgres:password@db.restoreproject123.supabase.co:5432/postgres')
  assert.throws(() => resolveRestoreConnectionTarget({ restoreUrl: directUrl, confirmedRestoreHost: 'db.otherproject123.supabase.co', poolerHost: 'aws-0-eu-west-1.pooler.supabase.com' }), /differs/)
  assert.throws(() => resolveRestoreConnectionTarget({ restoreUrl: directUrl, confirmedRestoreHost: 'db.restoreproject123.supabase.co', poolerHost: 'db.restoreproject123.supabase.co' }), /not a Supabase pooler/)
})

test('separate restore project accepts postgres database and rejects production', () => {
  assert.doesNotThrow(() => validateRestoreTargetIdentity({
    sourceProjectRef: 'qpfrobbaqblamgrbhjup',
    restoreProjectRef: 'restoreproject123',
    ownerConfirmedRestoreProjectRef: 'restoreproject123',
    sourceHost: 'aws-0-eu-west-1.pooler.supabase.com',
    restoreHost: 'aws-1-eu-west-1.pooler.supabase.com',
    ownerConfirmedRestoreHost: 'aws-1-eu-west-1.pooler.supabase.com',
    restoreDatabase: 'postgres',
  }))
  assert.throws(() => validateRestoreTargetIdentity({
    sourceProjectRef: 'qpfrobbaqblamgrbhjup',
    restoreProjectRef: 'qpfrobbaqblamgrbhjup',
    ownerConfirmedRestoreProjectRef: 'qpfrobbaqblamgrbhjup',
    sourceHost: 'aws-0-eu-west-1.pooler.supabase.com',
    restoreHost: 'aws-0-eu-west-1.pooler.supabase.com',
    ownerConfirmedRestoreHost: 'aws-0-eu-west-1.pooler.supabase.com',
    restoreDatabase: 'postgres',
  }), /different Supabase project|Restore host/)
})

test('restore preflight rejects existing application tables and archive checksum mismatches', () => {
  assert.throws(() => validateRestoreTargetHasNoApplicationTables(['public.users']), /already contain application tables/)
  assert.doesNotThrow(() => validateRestoreTargetHasNoApplicationTables([]))
  assert.doesNotThrow(() => validateArchiveSha256('a'.repeat(64), 'a'.repeat(64), null))
  assert.throws(() => validateArchiveSha256('a'.repeat(64), 'b'.repeat(64), null), /does not match/)
})

test('recovery evidence passes only after identity, row, sequence, function, and managed-schema checks pass', () => {
  const verified = {
    mismatches: [],
    missingSequences: [],
    missingFunctions: [],
    managedSchemasChanged: false,
    restoreIdentityMatches: true,
  }
  assert.equal(restoreVerificationPassed(verified), true)
  assert.equal(restoreVerificationPassed({ ...verified, mismatches: ['marketplace.products'] }), false)
  assert.equal(restoreVerificationPassed({ ...verified, managedSchemasChanged: true }), false)
  assert.equal(restoreVerificationPassed({ ...verified, restoreIdentityMatches: false }), false)
  assert.equal(restoreVerificationPassed({ ...verified, roleIssues: ['kitz_runtime is unsafe'] }), false)
})

test('isolated restore roles must exist as NOLOGIN, non-elevated roles with minimum runtime grants', () => {
  const role = (role_name) => ({
    role_name,
    role_exists: 't',
    can_login: 'f',
    superuser: 'f',
    create_database: 'f',
    create_role: 'f',
    replication: 'f',
    bypass_rls: 'f',
    public_usage: 't',
    public_create: 'f',
    marketplace_create: 'f',
    inherited_elevation: 'f',
    owned_application_objects: '0',
    required_privileges: 't',
  })
  const safeRoles = [role('admin_runtime'), role('kitz_runtime')]
  assert.deepEqual(verifyRestoreRuntimeRoles(safeRoles, { requirePrivileges: false }), [])
  assert.deepEqual(verifyRestoreRuntimeRoles(safeRoles), [])

  const unsafeRoles = [
    { ...role('admin_runtime'), can_login: 't', create_role: 't' },
    { ...role('kitz_runtime'), required_privileges: 'f', inherited_elevation: 't' },
  ]
  const issues = verifyRestoreRuntimeRoles(unsafeRoles)
  assert.ok(issues.some((issue) => /admin_runtime must be NOLOGIN/.test(issue)))
  assert.ok(issues.some((issue) => /admin_runtime has disallowed create role/.test(issue)))
  assert.ok(issues.some((issue) => /kitz_runtime lacks its required minimum/.test(issue)))
  assert.ok(issues.some((issue) => /kitz_runtime has disallowed inherited elevation/.test(issue)))
  assert.ok(verifyRestoreRuntimeRoles([role('admin_runtime')]).some((issue) => /kitz_runtime does not exist/.test(issue)))
})

test('final restore identity must match the initial isolated connection and expected project', () => {
  const initial = { database: 'postgres', host: '2001:db8::1', role: 'postgres', projectReference: 'restoreproject123' }
  const final = { ...initial }
  const expected = { initial, final, expectedDatabase: 'postgres', expectedProjectReference: 'restoreproject123' }
  assert.equal(restoreIdentityMatchesExpected(expected), true)
  assert.equal(restoreIdentityMatchesExpected({ ...expected, final: { ...final, host: '2001:db8::2' } }), false)
  assert.equal(restoreIdentityMatchesExpected({ ...expected, final: { ...final, role: 'admin_runtime' } }), false)
  assert.equal(restoreIdentityMatchesExpected({ ...expected, final: { ...final, database: 'template1' } }), false)
  assert.equal(restoreIdentityMatchesExpected({ ...expected, expectedProjectReference: 'productionproject' }), false)
})

test('backup target derives host from the URL and PostgreSQL major from the live server', () => {
  const host = 'aws-0-eu-west-1.pooler.supabase.com'
  assert.deepEqual(resolveDerivedBackupTarget('', host, null, null), { host, major: null })
  assert.deepEqual(resolveDerivedBackupTarget(host, host, null, null), { host, major: null })
  assert.equal(resolveDerivedPostgresMajor('', 17), 17)
  assert.equal(resolveDerivedPostgresMajor('17', 17), 17)
  assert.throws(() => resolveDerivedBackupTarget('wrong.example.com', host, null, null), /differs/)
  assert.throws(() => resolveDerivedPostgresMajor('16', 17), /differs/)
})

test('backup archive name is timestamped and custom-format', () => {
  const name = safeBackupArchiveName(new Date('2026-12-11T12:00:00.000Z'))
  assert.match(name, /^markethub-shared-postgres-2026-12-11T12-00-00-000Z-[a-f0-9-]+\.dump$/)
})

test('TOC parser accepts public objects without a public SCHEMA entry', () => {
  const listing = `64; 2615 19002 SCHEMA - marketplace postgres
415; 1259 18453 TABLE public monitoring_events postgres
414; 1259 18452 SEQUENCE public monitoring_events_id_seq postgres
5846; 0 18074 TABLE DATA public monitoring_events postgres
5934; 0 19340 TABLE DATA marketplace marketplace_products postgres
5933; 1259 19153 TABLE marketplace marketplace_products postgres
5077; 2606 18462 CONSTRAINT public monitoring_events monitoring_events_pkey postgres
5071; 1259 18465 INDEX public monitoring_events_occurred_idx postgres
`
  const toc = parsePgRestoreToc(listing)
  assert.ok(toc.schemas.includes('marketplace'))
  assert.ok(toc.tables.includes('public.monitoring_events'))
  assert.ok(toc.tableData.includes('public.monitoring_events'))
  assert.ok(toc.sequences.includes('public.monitoring_events_id_seq'))

  const inventory = {
    schemas: ['public', 'marketplace'],
    tables: ['public.monitoring_events', 'marketplace.marketplace_products'],
    sequences: ['public.monitoring_events_id_seq'],
    functionCount: 0,
  }
  assert.doesNotThrow(() => validateBackupArchiveContents(listing, inventory))
})

test('TOC validator rejects missing marketplace or monitoring table data', () => {
  const publicOnly = `415; 1259 18453 TABLE public monitoring_events postgres
5846; 0 18074 TABLE DATA public monitoring_events postgres
414; 1259 18452 SEQUENCE public monitoring_events_id_seq postgres
`
  assert.throws(() => validateBackupArchiveContents(publicOnly, {
    schemas: ['public', 'marketplace'],
    tables: ['public.monitoring_events', 'marketplace.marketplace_products'],
    sequences: ['public.monitoring_events_id_seq'],
    functionCount: 0,
  }), /application schemas: marketplace|live application tables: marketplace\.marketplace_products/)

  const noMonitoringData = `64; 2615 19002 SCHEMA - marketplace postgres
415; 1259 18453 TABLE public monitoring_events postgres
5933; 1259 19153 TABLE marketplace marketplace_products postgres
5934; 0 19340 TABLE DATA marketplace marketplace_products postgres
`
  assert.throws(() => validateBackupArchiveContents(noMonitoringData, {
    schemas: ['public', 'marketplace'],
    tables: ['public.monitoring_events', 'marketplace.marketplace_products'],
    sequences: [],
    functionCount: 0,
  }), /TABLE DATA for public\.monitoring_events/)
})

test('pg_restore list marks readable and unreadable archives', () => {
  assert.deepEqual(archiveReportFromPgRestoreList(0, '123; 123; TABLE public monitoring_events owner\n'), { readable: true, entries: 1 })
  assert.deepEqual(archiveReportFromPgRestoreList(1, ''), { readable: false, entries: 0 })
})

test('credential redaction removes URLs and sensitive environment values', () => {
  const text = 'postgresql://user:secret@db.example.com:5432/postgres password=hidden PGPASS=another'
  const redacted = redactPostgresSecrets(text, { secret: 'hidden', PGPASS: 'another' })
  assert.doesNotMatch(redacted, /secret@|hidden|another/)
  assert.match(redacted, /\[REDACTED DATABASE URL\]|\[REDACTED\]/)
})

test('interrupted backup is detected and zero-size backup cannot succeed', () => {
  assert.equal(isInterruptedBackup(1, 100), true)
  assert.equal(isInterruptedBackup(0, 0), true)
  assert.equal(backupAttemptSucceeded(0, 100, 0), true)
  assert.equal(backupAttemptSucceeded(0, 100, 1), false)
})

test('missing and empty archives fail validation', () => {
  assert.throws(() => validateArchiveForRestore(false, 100), /does not exist/)
  assert.throws(() => validateArchiveForRestore(true, 0), /empty/)
  assert.doesNotThrow(() => validateArchiveForRestore(true, 100))
})

test('explicit CA certificate selects verify-full and secure root certificate', () => {
  const pem = fs.readFileSync(caFile, 'utf8')
  const tls = resolvePostgresTlsConfiguration({ MARKETPLACE_DATABASE_CA: pem }, { libpqMajor: 19, connectionName: 'test' })
  assert.equal(tls.mode, 'explicit-ca')
  assert.equal(tls.sslMode, 'verify-full')
  assert.equal(tls.nodeSsl.rejectUnauthorized, true)
})

test('PostgreSQL 19 supports system trust store in verify-full mode', () => {
  assert.equal(supportsSslRootCertSystem(19), true)
  assert.equal(parsePgDumpMajorVersion('pg_dump (PostgreSQL) 19.0'), 19)
  const tls = resolvePostgresTlsConfiguration({}, { libpqMajor: 19, connectionName: 'test' })
  assert.equal(tls.mode, 'system-trust')
  assert.equal(tls.sslMode, 'verify-full')
  assert.equal(tls.sslRootCert, 'system')
})

test('missing CA is rejected when libpq cannot use system trust', () => {
  assert.throws(() => resolvePostgresTlsConfiguration({}, { libpqMajor: 16, connectionName: 'test' }), /certificate verification is required|MARKETPLACE_DATABASE_CA/)
})

test('invalid or missing CA file paths fail clearly', () => {
  assert.throws(() => resolvePostgresTlsConfiguration({ MARKETPLACE_DATABASE_CA_FILE: 'missing-ca.pem' }, { libpqMajor: 19, connectionName: 'test' }), /CA file could not be read|could not be read/) 
})

test('missing dedicated backup URL does not fall back to runtime configuration', () => {
  assert.equal(selectBackupDatabaseUrl({ DATABASE_URL: 'runtime', MARKETPLACE_DATABASE_URL: 'marketplace-runtime' }), null)
})

test('backup URL selection prioritizes the dedicated backup URL', () => {
  assert.equal(selectBackupDatabaseUrl({ MARKETPLACE_BACKUP_DATABASE_URL: 'postgresql://backup.project:secret@db.project.supabase.co:5432/postgres', MARKETPLACE_DATABASE_URL: 'postgresql://runtime.project:secret@db.project.supabase.co:5432/postgres' }), 'postgresql://backup.project:secret@db.project.supabase.co:5432/postgres')
})

test('only explicit backup URLs are selected, with an explicit direct candidate first', () => {
  assert.equal(selectBackupDatabaseUrl({ DATABASE_URL: 'runtime', MARKETPLACE_DATABASE_URL: 'alias' }), null)
  assert.equal(selectBackupDatabaseUrl({ MARKETPLACE_BACKUP_DATABASE_URL: 'pooler', MARKETHUB_APPROVED_BACKUP_DATABASE_URL: 'approved' }), 'pooler')
  assert.deepEqual(selectBackupConnectionCandidates({ MARKETPLACE_BACKUP_DATABASE_URL: 'pooler', MARKETPLACE_BACKUP_DIRECT_DATABASE_URL: 'direct' }), ['direct', 'pooler'])
})

test('pg_dump must be at least as new as the server', () => {
  assert.doesNotThrow(() => validateBackupClientCompatibility(19, 17))
  assert.throws(() => validateBackupClientCompatibility(16, 17), /older than PostgreSQL server/)
})

test('backup implementation imports its role-name validator', () => {
  const backupSource = fs.readFileSync(path.resolve('scripts/markethub-postgres-backup.mjs'), 'utf8')
  const tlsImport = backupSource.match(/import\s*\{([\s\S]*?)\}\s*from\s*['"]\.\/postgres-tls-config\.mjs['"]/)?.[1] ?? ''
  assert.match(tlsImport, /\bvalidateBackupRoleName\b/)
  assert.match(backupSource, /validateBackupRoleName\(role\)/)
  assert.equal(validateBackupRoleName('postgres'), 'postgres')
  assert.throws(() => validateBackupRoleName('markethub_runtime'), /application or migration role/) 
})

test('application and migration roles cannot authorize backups', () => {
  assert.throws(() => validateBackupRole('postgresql://kitz_runtime.project:secret@aws-0-pooler.supabase.com:5432/postgres'), /application or migration role/)
  assert.throws(() => validateBackupRole('postgresql://markethub_migrator.project:secret@aws-0-pooler.supabase.com:5432/postgres'), /application or migration role/)
})

test('service entries require verify-full and a matching explicit root or system trust', () => {
  assert.doesNotThrow(() => validatePostgresServiceTls('[backup]\nsslmode=verify-full\nsslrootcert=system\n', ['backup'], { sslMode: 'verify-full', sslRootCert: 'system' }))
  assert.throws(() => validatePostgresServiceTls('[backup]\nsslmode=require\n', ['backup'], { sslMode: 'verify-full', sslRootCert: 'system' }), /verify-full/)
  assert.doesNotThrow(() => validatePostgresServiceTls('[backup]\nsslmode=verify-full\nsslrootcert=C:/protected/supabase-ca.pem\n', ['backup'], { sslMode: 'verify-full', sslRootCert: 'C:/protected/supabase-ca.pem' }))
  assert.throws(() => validatePostgresServiceTls('[backup]\nsslmode=verify-full\n', ['backup'], { sslMode: 'verify-full', sslRootCert: 'C:/protected/supabase-ca.pem' }), /sslrootcert/)
})

test('repeated and concurrent runs receive unique credential directories', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'backup-dir-test-'))
  const dirs = await Promise.all(Array.from({ length: 8 }, () => createPrivateDirectory(root)))
  assert.equal(new Set(dirs.map(({ directory }) => directory)).size, dirs.length)
  const next = await createPrivateDirectory(root)
  assert.ok(!dirs.some(({ directory }) => directory === next.directory))
  await Promise.all([...dirs, next].map(({ cleanup }) => cleanup()))
  await fsp.rm(root, { recursive: true, force: true })
})

test('existing credentials are never overwritten and failed runs can clean their own directory', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'backup-dir-test-'))
  const preserved = path.join(root, 'pg_service.conf')
  await fsp.writeFile(preserved, 'existing user data', 'utf8')
  const run = await createPrivateDirectory(root)
  const file = path.join(run.directory, 'pg_service.conf')
  await writePrivateFile(file, 'temporary service credentials')
  await assert.rejects(() => writePrivateFile(file, 'must not overwrite'), /EEXIST/)
  assert.equal(await fsp.readFile(file, 'utf8'), 'temporary service credentials')
  try {
    throw new Error('simulated failed backup')
  } catch {
    await run.cleanup()
  }
  assert.equal(await fsp.readFile(preserved, 'utf8'), 'existing user data')
  await fsp.rm(root, { recursive: true, force: true })
})

test('Windows credential directories receive a current-user-only ACL', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'backup-acl-test-'))
  const calls = []
  const runCommand = (command, args) => {
    calls.push({ command, args })
    return command === 'whoami.exe'
      ? { status: 0, stdout: '"user","S-1-5-21-111-222-333-1001"' }
      : { status: 0, stdout: 'Successfully processed 1 files' }
  }
  const privateDirectory = await createPrivateDirectory(root, { platform: 'win32', run: runCommand })
  assert.deepEqual(calls[1].args, windowsAclArguments(privateDirectory.directory, 'S-1-5-21-111-222-333-1001'))
  assert.ok(calls[1].args.includes('*S-1-5-21-111-222-333-1001:(OI)(CI)F'))
  await privateDirectory.cleanup()
  await fsp.rm(root, { recursive: true, force: true })
})

test('recovery verification rejects production database targets', () => {
  assert.throws(() => validateRestoreTarget({ database: 'postgres', host: 'db.qpfrobbaqblamgrbhjup.supabase.co' }, { database: 'postgres', host: 'db.qpfrobbaqblamgrbhjup.supabase.co' }), /production/i)
  assert.doesNotThrow(() => validateRestoreTarget({ database: 'markethub_restore_test', host: 'db.restore.invalid' }, { database: 'postgres', host: 'db.qpfrobbaqblamgrbhjup.supabase.co' }))
})
