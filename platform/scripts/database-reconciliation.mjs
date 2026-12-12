function valueArray(value) {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object') return Object.values(value)
  return []
}

function normalizeSql(value) {
  return String(value ?? '').replace(/"([^"]+)"/g, '$1').replace(/\s+/g, ' ').trim()
}

function normalizeTableExpression(value, table) {
  return normalizeSql(value).replace(new RegExp(`(?:[a-z_][a-z0-9_$]*\\.)?${table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`, 'gi'), '')
}

function normalizeType(value) {
  return String(value ?? '').toLowerCase()
    .replace(/^character varying/, 'varchar')
    .replace(/^character\(/, 'char(')
    .replace(/\s+/g, ' ')
    .trim()
}

function keyByName(value) {
  return String(value?.name ?? '')
}

function compareNamed(expectedValues, observedValues, signature) {
  const expected = valueArray(expectedValues)
  const observed = valueArray(observedValues)
  const expectedByName = new Map(expected.map((value) => [keyByName(value), value]))
  const observedByName = new Map(observed.map((value) => [keyByName(value), value]))
  const missing = [...expectedByName.keys()].filter((name) => !observedByName.has(name)).sort()
  const unexpected = [...observedByName.keys()].filter((name) => !expectedByName.has(name)).sort()
  const changed = []
  for (const [name, expectedValue] of expectedByName) {
    const observedValue = observedByName.get(name)
    if (observedValue && signature(expectedValue) !== signature(observedValue)) {
      changed.push({ name, expected: expectedValue, observed: observedValue })
    }
  }
  return { missing, unexpected, changed }
}

function columnSignature(column) {
  return JSON.stringify({
    type: normalizeType(column.type ?? column.dataType),
    notNull: column.notNull ?? column.not_null ?? false,
    default: normalizeSql(column.default ?? column.defaultExpression ?? column.default_expression) || null,
    identity: column.identity ?? column.identity_generation ?? '',
    generated: column.generated ?? column.generation_expression ?? '',
  })
}

function keySignature(key) {
  return JSON.stringify([key.table ?? key.table_name, [...(key.columns ?? key.primary_key_columns ?? [])]])
}

function foreignKeySignature(key) {
  const action = (value) => String(value ?? 'no action').trim().toLowerCase().replaceAll('_', ' ')
  return JSON.stringify({
    table: key.table ?? key.table_name ?? key.tableFrom,
    schema: key.schema ?? key.target_schema ?? 'marketplace',
    targetTable: key.targetTable ?? key.target_table ?? key.tableTo,
    columns: key.columns ?? key.source_columns ?? key.columnsFrom,
    targetColumns: key.targetColumns ?? key.target_columns ?? key.columnsTo,
    onDelete: action(key.onDelete ?? key.on_delete),
    onUpdate: action(key.onUpdate ?? key.on_update),
    deferrable: key.deferrable ?? key.is_deferrable ?? false,
    initiallyDeferred: key.initiallyDeferred ?? key.initially_deferred ?? false,
  })
}

function indexSignature(index) {
  const columns = (index.columns ?? []).map((column) => typeof column === 'string'
    ? { expression: normalizeTableExpression(column, index.table ?? ''), isExpression: false, asc: true, nulls: 'last' }
    : {
      expression: normalizeTableExpression(column.expression ?? column.name, index.table ?? ''),
      isExpression: column.isExpression === true || column.is_expression === true,
      asc: column.asc !== false,
      nulls: String(column.nulls ?? 'last').toLowerCase(),
    })
  return JSON.stringify({
    unique: index.unique ?? index.isUnique ?? index.is_unique ?? false,
    method: String(index.method ?? 'btree').toLowerCase(),
    columns,
    predicate: normalizeTableExpression(index.where ?? index.predicate, index.table ?? ''),
    with: index.with ?? index.reloptions ?? {},
  })
}

function constraintSignature(constraint) {
  let definition = normalizeSql(constraint.definition ?? constraint.value ?? constraint.constraint_definition)
  definition = normalizeTableExpression(definition, constraint.table ?? '')
  definition = definition.replace(/^CHECK\s*/i, '').replace(/^UNIQUE\s*/i, '').trim()
  while (definition.startsWith('(') && definition.endsWith(')')) definition = definition.slice(1, -1).trim()
  return JSON.stringify({
    definition,
    columns: [...(constraint.columns ?? constraint.column_names ?? [])],
  })
}

function policySignature(policy) {
  return JSON.stringify({
    command: String(policy.command ?? policy.cmd ?? '').toLowerCase(),
    roles: [...(policy.roles ?? policy.applied_roles ?? [])].map(String).sort(),
    using: normalizeSql(policy.using ?? policy.qual),
    withCheck: normalizeSql(policy.withCheck ?? policy.with_check),
    permissive: policy.permissive ?? policy.polpermissive ?? true,
  })
}

function tableContract(table) {
  const rawColumns = valueArray(table.columns)
  const columns = rawColumns.map((column) => ({
    name: column.name,
    type: column.type,
    notNull: column.notNull === true,
    default: column.default ?? null,
    identity: column.identity ?? '',
    generated: column.generated ?? '',
    primaryKey: column.primaryKey === true,
  })).sort((left, right) => left.name.localeCompare(right.name))
  const primaryKeyColumns = valueArray(table.compositePrimaryKeys).flatMap((key) => key.columns ?? [])
  const simplePrimaryKeys = columns.filter((column) => column.primaryKey).map((column) => column.name)
  const primaryKeys = (primaryKeyColumns.length ? [primaryKeyColumns] : simplePrimaryKeys.length ? [simplePrimaryKeys] : [])
    .map((keyColumns) => ({ name: 'PRIMARY KEY', table: table.name, columns: keyColumns }))
  const foreignKeys = valueArray(table.foreignKeys).map((key) => ({
    name: key.name,
    table: key.tableFrom ?? table.name,
    schema: key.schemaTo ?? 'marketplace',
    targetTable: key.tableTo,
    columns: key.columnsFrom ?? [],
    targetColumns: key.columnsTo ?? [],
    onDelete: key.onDelete ?? 'no action',
    onUpdate: key.onUpdate ?? 'no action',
  }))
  const indexes = valueArray(table.indexes).map((index) => ({ ...index, name: index.name, table: table.name }))
  const checkConstraints = valueArray(table.checkConstraints).map((constraint) => ({ name: constraint.name, table: table.name, definition: constraint.value ?? '' }))
  const uniqueConstraints = valueArray(table.uniqueConstraints).map((constraint) => ({ name: constraint.name, table: table.name, columns: constraint.columns ?? [], definition: constraint.value ?? '' }))
  const policies = valueArray(table.policies).map((policy) => ({ ...policy, name: policy.name }))
  return {
    catalogContract: true,
    name: table.name,
    schema: table.schema ?? 'marketplace',
    columns,
    primaryKeys,
    foreignKeys,
    indexes,
    checkConstraints,
    uniqueConstraints,
    policies,
    rlsEnabled: table.isRLSEnabled === true,
    rlsForced: table.isRLSEnforced === true,
  }
}

export function snapshotTableContracts(snapshot) {
  return Object.values(snapshot?.tables ?? {}).map(tableContract).sort((left, right) => left.name.localeCompare(right.name))
}

export function expectedMarketplaceSequences(expectedTables) {
  return valueArray(expectedTables).flatMap((table) => valueArray(table.columns).flatMap((column) => {
    const defaultExpression = String(column.default ?? column.defaultExpression ?? '')
    const nextval = /nextval\(['"]?((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*)/i.exec(defaultExpression)?.[1]
    const identity = column.identity ?? column.identity_generation
    if (!nextval && !identity && !/^(?:smallserial|serial|bigserial)$/i.test(String(column.type ?? ''))) return []
    const name = nextval?.split('.').at(-1)?.replaceAll('"', '') ?? `${table.name}_${column.name}_seq`
    return [{ name, table: table.name, column: column.name, identity: identity ?? '' }]
  }))
}

function diffNamedObjects(expectedTables, observedTables, property, signature) {
  const expected = expectedTables.flatMap((table) => valueArray(table[property]).map((object) => ({ ...object, table: object.table ?? table.name })))
  const observed = observedTables.flatMap((table) => valueArray(table[property]).map((object) => ({ ...object, table: object.table ?? table.name })))
  return compareNamed(expected, observed, signature)
}

export function reconcileMarketplaceCatalog(expectedInput, observedInput) {
  const expectedTables = valueArray(expectedInput).map((table) => table.catalogContract === true ? table : tableContract(table))
    .sort((a, b) => a.name.localeCompare(b.name))
  const observedTables = valueArray(observedInput).map((table) => ({
    ...table,
    columns: valueArray(table.columns).sort((a, b) => a.name.localeCompare(b.name)),
    primaryKeys: valueArray(table.primaryKeys),
    foreignKeys: valueArray(table.foreignKeys),
    indexes: valueArray(table.indexes),
    checkConstraints: valueArray(table.checkConstraints),
    uniqueConstraints: valueArray(table.uniqueConstraints),
    policies: valueArray(table.policies),
  })).sort((a, b) => a.name.localeCompare(b.name))
  const expectedNames = new Set(expectedTables.map((table) => table.name))
  const observedNames = new Set(observedTables.map((table) => table.name))
  const tables = {
    missing: [...expectedNames].filter((name) => !observedNames.has(name)).sort(),
    unexpected: [...observedNames].filter((name) => !expectedNames.has(name)).sort(),
  }
  const tableResults = expectedTables.map((expected) => {
    const observed = observedTables.find((table) => table.name === expected.name)
    if (!observed) return { table: expected.name, status: 'missing', expected, observed: null }
    const columns = compareNamed(expected.columns, observed.columns, columnSignature)
    const primaryKeys = compareNamed(expected.primaryKeys, observed.primaryKeys, keySignature)
    const foreignKeys = compareNamed(expected.foreignKeys, observed.foreignKeys, foreignKeySignature)
    const indexes = compareNamed(expected.indexes, observed.indexes, indexSignature)
    const checkConstraints = compareNamed(expected.checkConstraints, observed.checkConstraints, constraintSignature)
    const uniqueConstraints = compareNamed(expected.uniqueConstraints, observed.uniqueConstraints, constraintSignature)
    const policies = compareNamed(expected.policies, observed.policies, policySignature)
    const rowSecurity = {
      expectedEnabled: expected.rlsEnabled,
      observedEnabled: observed.rlsEnabled === true,
      expectedForced: expected.rlsForced,
      observedForced: observed.rlsForced === true,
    }
    const rowSecurityChanged = rowSecurity.expectedEnabled !== rowSecurity.observedEnabled
      || rowSecurity.expectedForced !== rowSecurity.observedForced
    const result = { table: expected.name, status: 'passed', columns, primaryKeys, foreignKeys, indexes, checkConstraints, uniqueConstraints, rowSecurity, policies }
    if (rowSecurityChanged || [columns, primaryKeys, foreignKeys, indexes, checkConstraints, uniqueConstraints, policies]
      .some((diff) => diff.missing.length || diff.unexpected.length || diff.changed.length)) result.status = 'failed'
    return result
  })
  const unexpectedTables = observedTables.filter((table) => !expectedNames.has(table.name))
  const details = [
    ...tables.missing.map((name) => `Marketplace table is missing: ${name}.`),
    ...tables.unexpected.map((name) => `Unexpected Marketplace table is present: ${name}.`),
  ]
  for (const table of unexpectedTables) {
    details.push(`Unexpected table ${table.name} has ${valueArray(table.columns).length} columns and must be assigned an owner/source before approval.`)
  }
  for (const result of tableResults) {
    if (result.status !== 'failed') continue
    for (const [objectType, diff] of Object.entries(result).filter(([, value]) => value && typeof value === 'object' && 'missing' in value)) {
      for (const name of diff.missing) details.push(`${result.table} missing ${objectType}: ${name}.`)
      for (const name of diff.unexpected) details.push(`${result.table} has unexpected ${objectType}: ${name}.`)
      for (const change of diff.changed) details.push(`${result.table} ${objectType} changed: ${change.name}.`)
    }
    if (result.rowSecurity.expectedEnabled !== result.rowSecurity.observedEnabled) details.push(`${result.table} RLS enabled state differs from the approved snapshot.`)
    if (result.rowSecurity.expectedForced !== result.rowSecurity.observedForced) details.push(`${result.table} FORCE RLS state differs from the approved snapshot.`)
  }
  return {
    status: details.length ? 'blocked' : 'passed',
    expectedTableCount: expectedTables.length,
    observedTableCount: observedTables.length,
    tables,
    tableResults,
    unexpectedTables,
    issues: details,
  }
}

export function evaluateRolePrivilegeInventory(rows, {
  runtimeRole = 'markethub_runtime',
  migrationRole = 'markethub_migrator',
  preflightRole = 'markethub_preflight',
  schemaOwnerRole = 'markethub_schema_owner',
  runtimeRequiredPrivileges = [],
} = {}) {
  const issues = []
  const roles = new Map((rows ?? []).map((role) => [role.role_name, role]))
  const get = (roleName) => roles.get(roleName)
  const truthy = (value) => value === true || value === 't' || value === 'true'
  const privilegedFlags = ['superuser', 'create_database', 'create_role', 'replication', 'bypass_rls', 'inherited_elevation']
  const ensurePresent = (roleName) => {
    const role = get(roleName)
    if (!role || !truthy(role.role_exists)) issues.push(`Required database role ${roleName} does not exist.`)
    return role
  }
  const ensureNoElevation = (roleName, role) => {
    for (const flag of privilegedFlags) if (truthy(role?.[flag])) issues.push(`Database role ${roleName} has disallowed ${flag.replaceAll('_', ' ')} privilege.`)
  }
  const tableGrants = (role, schema) => (role?.[schema === 'marketplace' ? 'marketplace_table_privileges' : 'public_table_privileges'] ?? [])
  const hasGrant = (grants, table, privilege) => grants.some((grant) => grant.table === table && grant.privileges?.includes(privilege))

  const runtime = ensurePresent(runtimeRole)
  ensureNoElevation(runtimeRole, runtime)
  if (truthy(runtime?.marketplace_create) || truthy(runtime?.public_create)) issues.push(`Runtime role ${runtimeRole} has schema CREATE privileges.`)
  if (tableGrants(runtime, 'public').length) issues.push(`Runtime role ${runtimeRole} has unexpected Kitz public-schema table privileges.`)
  for (const required of runtimeRequiredPrivileges) {
    if (!hasGrant(tableGrants(runtime, 'marketplace'), required.table, required.privilege)) {
      issues.push(`Runtime role ${runtimeRole} lacks ${required.privilege} on marketplace.${required.table}.`)
    }
  }

  const migrator = ensurePresent(migrationRole)
  ensureNoElevation(migrationRole, migrator)
  if (!truthy(migrator?.marketplace_usage)) issues.push(`Migration role ${migrationRole} lacks USAGE on marketplace.`)
  if (truthy(migrator?.marketplace_create) || truthy(migrator?.public_create)) issues.push(`Migration role ${migrationRole} has schema CREATE privileges.`)
  if (tableGrants(migrator, 'marketplace').length || tableGrants(migrator, 'public').length) issues.push(`Migration role ${migrationRole} has direct application table privileges.`)

  const preflight = ensurePresent(preflightRole)
  ensureNoElevation(preflightRole, preflight)
  if (truthy(preflight?.marketplace_create) || truthy(preflight?.public_create)) issues.push(`Preflight role ${preflightRole} has schema CREATE privileges.`)
  if (tableGrants(preflight, 'marketplace').length || tableGrants(preflight, 'public').length) issues.push(`Preflight role ${preflightRole} has direct application table privileges.`)

  const schemaOwner = ensurePresent(schemaOwnerRole)
  ensureNoElevation(schemaOwnerRole, schemaOwner)
  if (truthy(schemaOwner?.can_login)) issues.push(`Schema-owner role ${schemaOwnerRole} must be NOLOGIN.`)

  for (const roleName of ['anon', 'authenticated']) {
    const role = get(roleName)
    if (!role || !truthy(role.role_exists)) {
      issues.push(`Supabase role ${roleName} does not exist; Data API grant isolation cannot be verified.`)
      continue
    }
    if (truthy(role.marketplace_usage) || truthy(role.marketplace_create) || tableGrants(role, 'marketplace').length) {
      issues.push(`Supabase role ${roleName} can access the Marketplace schema or tables.`)
    }
    if ((role.marketplace_sequence_privileges ?? []).length || (role.marketplace_function_privileges ?? []).some((fn) => fn.execute)) {
      issues.push(`Supabase role ${roleName} has Marketplace sequence or function privileges.`)
    }
  }
  return [...new Set(issues)]
}

export { normalizeSql, normalizeType }
