import dotenv from 'dotenv'
import { RouterOSAPI } from 'routeros-api'
import { buildMatrixProvisionScript } from '../server/src/modules/routers/matrix-provision-script.ts'

dotenv.config({ path: '.env' })

const host = process.env.MIKROTIK_HOST?.trim()
const port = Number(process.env.MIKROTIK_PORT ?? 8728)
const user = process.env.MIKROTIK_USERNAME?.trim()
const password = process.env.MIKROTIK_PASSWORD

if (!host || !user || !password) {
  console.error(JSON.stringify({ status: 'failed', error: 'CHR environment variables are missing.' }))
  process.exitCode = 1
} else {
  const script = buildMatrixProvisionScript({ publicOrigin: 'https://matrixx.co.ke', token: 'CHR_TEST_TOKEN_INVALID' })
  const api = new RouterOSAPI({ host, user, password, port, timeout: 15000, keepalive: false })

  try {
    await api.connect()

    const existingFiles = await api.write(['/file/print'])
    for (const file of existingFiles.filter((item) => item.name === 'matrix-provision.rsc')) {
      if (file['.id']) await api.write(['/file/remove', `=.id=${file['.id']}`])
    }

    await api.write(['/file/add', '=name=matrix-provision.rsc', `=contents=${script}`])
    await api.write(['/import', '=file-name=matrix-provision.rsc'])

    const schedulers = await api.write(['/system/scheduler/print'])
    const scripts = await api.write(['/system/script/print'])

    const heartbeatSchedulers = schedulers.filter((item) => item.comment === 'MATRIX heartbeat')
    const heartbeatScripts = scripts.filter((item) => item.name === 'MATRIXX-heartbeat')

    console.log(JSON.stringify({
      status: 'imported',
      heartbeatSchedulers: heartbeatSchedulers.length,
      heartbeatScripts: heartbeatScripts.length,
      lines: script.split(/\n/).length,
      tokenRedacted: true,
    }))

    await api.write(['/import', '=file-name=matrix-provision.rsc'])

    const repeatedSchedulers = (await api.write(['/system/scheduler/print'])).filter((item) => item.comment === 'MATRIX heartbeat')
    const repeatedScripts = (await api.write(['/system/script/print'])).filter((item) => item.name === 'MATRIXX-heartbeat')

    console.log(JSON.stringify({
      status: 'repeat-imported',
      heartbeatSchedulers: repeatedSchedulers.length,
      heartbeatScripts: repeatedScripts.length,
      idempotent: repeatedSchedulers.length === 1 && repeatedScripts.length === 1,
    }))
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    const sanitized = raw.replaceAll(password, '[REDACTED]').replaceAll(user, '[REDACTED_USER]')
    console.error(JSON.stringify({ status: 'failed', error: sanitized }))
    process.exitCode = 1
  } finally {
    if (api.connected) await api.close().catch(() => undefined)
  }
}
