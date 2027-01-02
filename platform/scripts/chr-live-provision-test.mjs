import dotenv from 'dotenv'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { RouterOSAPI, RouterOSClient } from 'routeros-api'

dotenv.config({ path: '.env' })

const host = process.env.MIKROTIK_HOST?.trim()
const port = Number(process.env.MIKROTIK_PORT ?? 8728)
const user = process.env.MIKROTIK_USERNAME?.trim()
const password = process.env.MIKROTIK_PASSWORD

function safeError(error) {
  let text = error instanceof Error ? error.message : String(error)
  if (password) text = text.split(password).join('[REDACTED]')
  if (user) text = text.split(user).join('[REDACTED_USER]')
  return text
}

function readClipboardCommand() {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) throw new Error('Could not read the provisioning command from the clipboard.')
  return result.stdout.trim()
}

function extractProvisionUrl(command) {
  const match = command.match(/https:\/\/matrixx\.co\.ke\/api\/router\/provision\/[A-Za-z0-9_-]+/)
  return match?.[0] ?? null
}

if (!host || !user || !password) {
  console.error(JSON.stringify({ status: 'failed', error: 'CHR environment variables are missing.' }))
  process.exitCode = 1
} else {
  let provisionUrl = null
  try {
    provisionUrl = extractProvisionUrl(readClipboardCommand())
  } catch (error) {
    console.error(JSON.stringify({ status: 'failed', error: safeError(error) }))
    process.exitCode = 1
  }

  if (provisionUrl) {
    const api = new RouterOSAPI({ host, user, password, port, timeout: 15000, keepalive: false })
    const menuApi = new RouterOSClient({ host, user, password, port, timeout: 15000, keepalive: false })

    try {
      let endpointStatus = null
      let endpointBytes = null
      let endpointSha256 = null
      let body = ''
      try {
        const response = await fetch(provisionUrl, { signal: AbortSignal.timeout(15000), headers: { Accept: 'text/plain' } })
        endpointStatus = response.status
        body = await response.text()
        endpointBytes = Buffer.byteLength(body)
        endpointSha256 = createHash('sha256').update(body).digest('hex')
      } catch (error) {
        throw new Error(`Provisioning endpoint unreachable: ${safeError(error)}`)
      }

      if (endpointStatus !== 200) {
        console.log(JSON.stringify({ status: 'endpoint-not-importable', endpoint: { status: endpointStatus, bytes: endpointBytes, sha256: endpointSha256 }, importResult: null }))
      } else {
        await api.connect()

        const existingFiles = await api.write(['/file/print'])
        for (const file of existingFiles.filter((item) => item.name === 'matrix-provision.rsc')) {
          if (file['.id']) {
            try { await api.write(['/file/remove', `=.id=${file['.id']}`]) } catch {}
          }
        }

        const menuClient = await menuApi.connect()
        await menuClient.menu('/tool').exec('fetch', {
          mode: 'https',
          'check-certificate': 'yes',
          url: provisionUrl,
          'dst-path': 'matrix-provision.rsc',
        })

        await new Promise((resolve) => setTimeout(resolve, 2000))

        const downloaded = await api.write(['/file/print'])
        const provisionFile = downloaded.find((item) => item.name === 'matrix-provision.rsc')

        if (!provisionFile) throw new Error('CHR did not download matrix-provision.rsc.')

        let importError = null
        try {
          await api.write(['/import', '=file-name=matrix-provision.rsc'])
        } catch (error) {
          importError = safeError(error)
        }

        const schedulers = await api.write(['/system/scheduler/print'])
        const scripts = await api.write(['/system/script/print'])

        const line1 = body.split(/\r?\n/)[0] ?? ''
        const column120 = line1.length >= 120 ? line1.slice(108, 132) : null

        console.log(JSON.stringify({
          status: importError ? 'import-failed' : 'imported',
          endpoint: { status: endpointStatus, bytes: endpointBytes, sha256: endpointSha256 },
          importError,
          line1Length: line1.length,
          column120Context: column120,
          heartbeatSchedulers: schedulers.filter((item) => item.comment === 'MATRIX heartbeat').length,
          heartbeatScripts: scripts.filter((item) => item.name === 'MATRIXX-heartbeat').length,
          tokenRedacted: true,
        }))

        for (const file of (await api.write(['/file/print'])).filter((item) => item.name === 'matrix-provision.rsc')) {
          if (file['.id']) {
            try { await api.write(['/file/remove', `=.id=${file['.id']}`]) } catch {}
          }
        }
      }
    } catch (error) {
      console.error(JSON.stringify({ status: 'failed', error: safeError(error) }))
      process.exitCode = 1
    } finally {
      if (menuApi.isConnected()) await menuApi.close().catch(() => undefined)
      if (api.connected) await api.close().catch(() => undefined)
    }
  }
}
