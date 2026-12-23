import { RouterOSClient } from 'routeros-api'

type ProbeRequest = {
  host: string
  username: string
  password: string
  port?: number
}

let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', async () => {
  let request: ProbeRequest
  try {
    request = JSON.parse(input) as ProbeRequest
  } catch {
    process.stdout.write(JSON.stringify({ ok: false, error: 'Invalid RouterOS probe request.' }))
    process.exitCode = 1
    return
  }

  const client = new RouterOSClient({
    host: request.host,
    user: request.username,
    password: request.password,
    port: request.port ?? 8728,
    timeout: 8000,
  })

  try {
    const menu = await client.connect()
    const resource = await menu.menu('/system resource').getOnly()
    process.stdout.write(JSON.stringify({ ok: true, resource }))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'RouterOS API connection failed.'
    process.stdout.write(JSON.stringify({ ok: false, error: message }))
    process.exitCode = 1
  } finally {
    await client.close().catch(() => undefined)
  }
})
