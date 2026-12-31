import pg from 'pg'

const pool = new pg.Pool({
  connectionString: process.env.MARKETPLACE_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
})

try {
  const client = await pool.connect()
  try {
    const result = await client.query(`
      SELECT
        to_regclass('marketplace.matrix_router_provisioning_tokens') AS tokens,
        to_regclass('marketplace.matrix_router_provisioning_attempts') AS attempts,
        to_regclass('marketplace.matrix_router_connection_sessions') AS sessions,
        to_regclass('marketplace.matrix_router_heartbeats') AS heartbeats,
        to_regclass('marketplace.matrix_router_sync_history') AS sync_history,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'marketplace'
            AND table_name = 'matrix_platform_routers'
            AND column_name = 'identity'
        ) AS identity_exists
    `)
    console.log(JSON.stringify(result.rows[0], null, 2))
  } finally {
    client.release()
  }
} finally {
  await pool.end()
}
