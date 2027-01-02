import dotenv from 'dotenv'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { RouterOSAPI, RouterOSClient } from 'routeros-api'

dotenv.config({ path: '.env' })

const host = process.env.MIKROTIK_HOST?.trim()
const port = Number(process.env.MIKROTIK_PORT ?? 8728)
const user = process.env.MIKROTIK_USERNAME?.trim()
const password = process.env.MIKROTIK_PASSWORD

function fail(message, details = {}) {
  console.error(JSON.stringify({ status: 'failed', error: message, ...details }))
  process.exitCode = 1
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function sanitize(value) {
  let output = String(value)
  if (password) output = output.split(password).join('[REDACTED]')
  if (user) output = output.split(user).join('[REDACTED_USER]')
  return output
}

function readClipboardCommand() {
  if (process.platform !== 'win32') throw new Error('This test currently requires Windows clipboard access.')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) throw new Error('Could not read the generated provisioning command from the Windows clipboard.')
  return result.stdout.trim()
}

function extractProvisionUrl(command) {
  const match = command.match(/https:\/\/matrixx\.co\.ke\/api\/router\/provision\/[A-Za-z0-9_-]+/)
  return match?.[0] ?? null
}

async function routerPrint(api, path) {
  try {
    return await api.write([`${path}/print`])
  } catch (error) {
    throw new Error(`${path} print failed: ${sanitize(error instanceof Error ? error.message : String(error))}`)
  }
}

async function snapshot(api) {
  const [identity, resource, interfaces, addresses, pools, dhcpServers, hotspots, hotspotProfiles, nat, filter, mangle, schedulers, files] = await Promise.all([
    routerPrint(api, '/system/identity'),
    routerPrint(api, '/system/resource'),
    routerPrint(api, '/interface'),
    routerPrint(api, '/ip/address'),
    routerPrint(api, '/ip/pool'),
    routerPrint(api, '/ip/dhcp-server'),
    routerPrint(api, '/ip/hotspot'),
    routerPrint(api, '/ip/hotspot/profile'),
    routerPrint(api, '/ip/firewall/nat'),
    routerPrint(api, '/ip/firewall/filter'),
    routerPrint(api, '/ip/firewall/mangle'),
    routerPrint(api, '/system/scheduler'),
    routerPrint(api, '/file'),
  ])

  return {
    identity,
    resource,
    interfaces,
    ipAddresses: addresses,
    ipPools: pools,
    dhcpServers,
    hotspots,
    hotspotProfiles,
    firewallNat: nat,
    firewallFilter: filter,
    firewallMangle: mangle,
    schedulers,
    files: files.map((item) => {
      const { contents: _contents, ...safeItem } = item
      return safeItem
    }),
  }
}

async function removeMatrixTestScript(api) {
  const existing = await routerPrint(api, '/system/script')
  for (const item of existing.filter((entry) => entry.name === 'MATRIX-CHR-PROVISION-E2E')) {
    const id = item['.id'] ?? item.id
    if (id) await api.write(['/system/script/remove', `=.id=${id}`])
  }
}

if (!host || !user || !password) {
  fail('CHR host, username, or password environment setting is missing.')
} else if (!Number.isInteger(port) || port < 1 || port > 65535) {
  fail('MIKROTIK_PORT must be a valid TCP port.')
} else {
  let command
  let provisionUrl
  let api
  let menuApi

  try {
    command = readClipboardCommand()
    provisionUrl = extractProvisionUrl(command)
    if (!provisionUrl) throw new Error('The copied provisioning command did not contain a valid matrixx.co.ke provisioning URL.')
  } catch (error) {
    fail(sanitize(error instanceof Error ? error.message : String(error)))
  }

  if (provisionUrl) {
    api = new RouterOSAPI({ host, user, password, port, timeout: 15000, keepalive: false })

    try {
      await api.connect()

      const before = await snapshot(api)

      let endpointStatus = null
      let endpointBytes = null
      let endpointSha256 = null
      let endpointPreview = null
      try {
        const response = await fetch(provisionUrl, { signal: AbortSignal.timeout(15000), headers: { Accept: 'text/plain' } })
        endpointStatus = response.status
        const body = await response.text()
        endpointBytes = Buffer.byteLength(body)
        endpointSha256 = createHash('sha256').update(body).digest('hex')
        const token = provisionUrl.split('/').pop() ?? ''
        endpointPreview = sanitize(body.replaceAll(token, '[REDACTED_TOKEN]').replaceAll(password ?? '', '[REDACTED]').replaceAll(user ?? '', '[REDACTED_USER]').slice(0, 700))
      } catch (error) {
        endpointStatus = 'UNREACHABLE'
      }

      for (const item of before.firewallMangle.filter((entry) => entry.comment === 'MATRIX HTTPS MSS')) {
        const id = item['.id'] ?? item.id
        if (id) await api.write(['/ip/firewall/mangle/remove', `=.id=${id}`])
      }

      let firstRunError = null
      let firstFetchVerified = false
      try {
        menuApi = new RouterOSClient({ host, user, password, port, timeout: 15000, keepalive: false })
        const menuClient = await menuApi.connect()
        await menuClient.menu('/tool').exec('fetch', { mode: 'https', 'check-certificate': 'yes', url: provisionUrl, 'dst-path': 'matrix-provision.rsc' })
        await delay(2000)
        const fetched = await routerPrint(api, '/file')
        const provisionFile = fetched.find((item) => item.name === 'matrix-provision.rsc')
        if (!provisionFile) throw new Error('CHR did not download matrix-provision.rsc.')
        firstFetchVerified = true
        try {
          await api.write(['/import', '=name=matrix-provision.rsc'])
        } catch (importError) {
          await api.write(['/import', '=file-name=matrix-provision.rsc'])
        }
        await delay(1500)
      } catch (error) {
        firstRunError = sanitize(error instanceof Error ? error.message : String(error))
        await delay(1500)
      }

      const afterFirst = await snapshot(api)

      const filesAfterFirst = afterFirst.files.filter((item) => item.name === 'matrix-provision.rsc')
      for (const item of filesAfterFirst) {
        const id = item['.id'] ?? item.id
        if (id) await api.write(['/file/remove', `=.id=${id}`])
      }

      let secondRunError = null
      if (!firstRunError) {
        try {
          for (const item of afterFirst.firewallMangle.filter((entry) => entry.comment === 'MATRIX HTTPS MSS')) {
            const id = item['.id'] ?? item.id
            if (id) await api.write(['/ip/firewall/mangle/remove', `=.id=${id}`])
          }
          if (!menuApi?.isConnected()) {
            menuApi = new RouterOSClient({ host, user, password, port, timeout: 15000, keepalive: false })
            await menuApi.connect()
          }
          const menuClient = menuApi.api()
          await menuClient.menu('/tool').exec('fetch', { mode: 'https', 'check-certificate': 'yes', url: provisionUrl, 'dst-path': 'matrix-provision.rsc' })
          await delay(2000)
          const fetched = await routerPrint(api, '/file')
          if (!fetched.find((item) => item.name === 'matrix-provision.rsc')) throw new Error('CHR did not download matrix-provision.rsc on repeat.')
          try {
            await api.write(['/import', '=name=matrix-provision.rsc'])
          } catch (importError) {
            await api.write(['/import', '=file-name=matrix-provision.rsc'])
          }
          await delay(1500)
        } catch (error) {
          secondRunError = sanitize(error instanceof Error ? error.message : String(error))
          await delay(1500)
        }
      }

      const afterSecond = !firstRunError ? await snapshot(api) : afterFirst
      const filesAfterSecond = afterSecond.files.filter((item) => item.name === 'matrix-provision.rsc')
      for (const item of filesAfterSecond) {
        const id = item['.id'] ?? item.id
        if (id) await api.write(['/file/remove', `=.id=${id}`])
      }

      const matrixMangleBefore = before.firewallMangle.filter((item) => item.comment === 'MATRIX HTTPS MSS')
      const matrixMangleAfterFirst = afterFirst.firewallMangle.filter((item) => item.comment === 'MATRIX HTTPS MSS')
      const matrixMangleAfterSecond = afterSecond.firewallMangle.filter((item) => item.comment === 'MATRIX HTTPS MSS')
      const matrixSchedulersBefore = before.schedulers.filter((item) => item.comment === 'MATRIX heartbeat')
      const matrixSchedulersAfterFirst = afterFirst.schedulers.filter((item) => item.comment === 'MATRIX heartbeat')
      const matrixSchedulersAfterSecond = afterSecond.schedulers.filter((item) => item.comment === 'MATRIX heartbeat')
      const provisionFileAfterFirst = afterFirst.files.filter((item) => item.name === 'matrix-provision.rsc')
      const provisionFileAfterSecond = afterSecond.files.filter((item) => item.name === 'matrix-provision.rsc')

      console.log(JSON.stringify({
        status: 'completed',
        target: { host, port, protocol: 'routeros-api', certificateValidation: 'enabled by provisioning command' },
        endpoint: { status: endpointStatus, bytes: endpointBytes, sha256: endpointSha256, redactedPreview: endpointPreview },
        importResult: { firstRunError, secondRunError },
        before,
        afterFirstImport: afterFirst,
        afterSecondImport: afterSecond,
        findings: {
          mangleBeforeCount: matrixMangleBefore.length,
          mangleAfterFirstCount: matrixMangleAfterFirst.length,
          mangleAfterSecondCount: matrixMangleAfterSecond.length,
          schedulerBeforeCount: matrixSchedulersBefore.length,
          schedulerAfterFirstCount: matrixSchedulersAfterFirst.length,
          schedulerAfterSecondCount: matrixSchedulersAfterSecond.length,
          provisionFileAfterFirstCount: provisionFileAfterFirst.length,
          provisionFileAfterSecondCount: provisionFileAfterSecond.length,
        },
      }, null, 2))
    } catch (error) {
      fail(sanitize(error instanceof Error ? error.message : String(error)))
    } finally {
      if (menuApi?.isConnected()) await menuApi.close().catch(() => undefined)
      if (api?.connected) await api.close().catch(() => undefined)
    }
  }
}
