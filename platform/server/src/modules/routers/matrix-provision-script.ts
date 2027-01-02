export type MatrixProvisionScriptOptions = {
  publicOrigin: string
  token: string
}

function escapeRouterOsString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')
}

function originBaseUrl(publicOrigin: string): string {
  const url = new URL(publicOrigin)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('MATRIXX provisioning origin must use HTTP or HTTPS.')
  url.pathname = '/'
  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/$/, '')
}

export function buildMatrixProvisionScript({ publicOrigin, token }: MatrixProvisionScriptOptions): string {
  if (!token.trim()) throw new Error('MATRIXX provisioning token is required.')
  const origin = originBaseUrl(publicOrigin)
  const heartbeatUrl = `${origin}/api/router/heartbeat`
  const completeUrl = `${origin}/api/router/provision/${encodeURIComponent(token)}/complete`
  const heartbeatCommand = `/tool fetch mode=https check-certificate=yes http-method=post http-header-field="Authorization: Bearer ${token}" http-data="{}" url="${heartbeatUrl}" dst-path="matrix-heartbeat.txt"`
  const escapedHeartbeatCommand = escapeRouterOsString(heartbeatCommand)

  return [
    ':put "MATRIX: provisioning configuration started"',
    '/system scheduler remove [find comment="MATRIX heartbeat"]',
    '/system script remove [find name="MATRIXX-heartbeat"]',
    `/system script add name="MATRIXX-heartbeat" source="${escapedHeartbeatCommand}"`,
    '/system scheduler add name="MATRIX heartbeat" interval=30s comment="MATRIX heartbeat" on-event="/system script run MATRIXX-heartbeat"',
    `:do { /tool fetch mode=https check-certificate=yes http-method=post http-header-field="Authorization: Bearer ${token}" http-data="{}" url="${completeUrl}" dst-path="matrix-complete.txt" } on-error={ :put "MATRIX: completion fetch failed" }`, 
    ':put "MATRIX: provisioning handshake submitted"',
  ].join('\n')
}

export function buildMatrixProvisionDownloadCommand(publicOrigin: string, token: string): string {
  const origin = originBaseUrl(publicOrigin)
  const provisionUrl = `${origin}/api/router/provision/${encodeURIComponent(token)}`
  return [
    ':do { /ip firewall mangle remove [find comment="MATRIX HTTPS MSS"] } on-error={}',
    `/tool fetch mode=https check-certificate=yes url="${provisionUrl}" dst-path="matrix-provision.rsc"`,
    ':delay 2s',
    '/import matrix-provision.rsc',
    '/file remove matrix-provision.rsc',
  ].join('\n')
}
