import dotenv from 'dotenv'
import { RouterOSAPI } from 'routeros-api'

dotenv.config({ path: '.env' })

const host = process.env.MIKROTIK_HOST?.trim()
const port = Number(process.env.MIKROTIK_PORT ?? 8728)
const user = process.env.MIKROTIK_USERNAME?.trim()
const password = process.env.MIKROTIK_PASSWORD

if (!host || !user || !password) {
  console.error(JSON.stringify({ status: 'failed', error: 'CHR environment variables are missing.' }))
  process.exitCode = 1
} else {
  const api = new RouterOSAPI({ host, user, password, port, timeout: 15000, keepalive: false })
  try {
    await api.connect()
    const schedulers = await api.write(['/system/scheduler/print'])
    for (const item of schedulers.filter((entry) => entry.comment === 'MATRIX heartbeat')) {
      if (item['.id']) await api.write(['/system/scheduler/remove', `=.id=${item['.id']}`])
    }
    const scripts = await api.write(['/system/script/print'])
    for (const item of scripts.filter((entry) => entry.name === 'MATRIXX-heartbeat')) {
      if (item['.id']) await api.write(['/system/script/remove', `=.id=${item['.id']}`])
    }
    const files = await api.write(['/file/print'])
    for (const item of files.filter((entry) => entry.name === 'matrix-provision.rsc')) {
      if (item['.id']) await api.write(['/file/remove', `=.id=${item['.id']}`])
    }
    console.log(JSON.stringify({ status: 'cleaned' }))
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    console.error(JSON.stringify({ status: 'failed', error: raw.replaceAll(password, '[REDACTED]').replaceAll(user, '[REDACTED_USER]') }))
    process.exitCode = 1
  } finally {
    if (api.connected) await api.close().catch(() => undefined)
  }
}
