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
    const scripts = await api.write(['/system/script/print'])
    const logs = await api.write(['/log/print'])
    const heartbeatSchedulers = schedulers.filter((item) => item.comment === 'MATRIX heartbeat')
    const heartbeatScripts = scripts.filter((item) => item.name === 'MATRIXX-heartbeat')
    console.log(JSON.stringify({
      schedulers: heartbeatSchedulers.map((item) => ({ name: item.name, interval: item.interval, onEvent: item['on-event'], disabled: item.disabled })),
      scripts: heartbeatScripts.map((item) => ({ name: item.name, sourceRedacted: typeof item.source === 'string' ? item.source.replace(/Bearer [^\s\"]+/g, 'Bearer [REDACTED]') : null })),
      recentLogs: logs.slice(-20).map((item) => ({ time: item.time, topics: item.topics, message: typeof item.message === 'string' ? item.message.replace(/Bearer [^\s\"]+/g, 'Bearer [REDACTED]').replaceAll(password, '[REDACTED]').replaceAll(user, '[REDACTED_USER]') : null })),
    }))
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    console.error(JSON.stringify({ status: 'failed', error: raw.replaceAll(password, '[REDACTED]').replaceAll(user, '[REDACTED_USER]') }))
    process.exitCode = 1
  } finally {
    if (api.connected) await api.close().catch(() => undefined)
  }
}
