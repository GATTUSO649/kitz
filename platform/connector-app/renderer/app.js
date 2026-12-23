const setupCard = document.querySelector('#setup-card')
const successCard = document.querySelector('#success-card')
const connectButton = document.querySelector('#connect')
const message = document.querySelector('#message')
const progress = document.querySelector('#progress')
const discoveryResults = document.querySelector('#discovery-results')

document.querySelector('#discover').addEventListener('click', async (event) => {
  const button = event.currentTarget
  button.disabled = true
  discoveryResults.hidden = false
  discoveryResults.textContent = 'Scanning directly connected private subnets for RouterOS API endpoints…'
  try {
    const result = await window.matrixConnector.discover()
    discoveryResults.replaceChildren()
    if (!result.candidates.length) {
      discoveryResults.textContent = result.scannedHosts ? `No RouterOS API or HTTPS endpoints responded across ${result.scannedHosts} local hosts. You can still enter the router URL manually.` : 'No directly connected private IPv4 subnet with 254 or fewer hosts was found. Enter the router URL manually.'
      return
    }
    const heading = document.createElement('p')
    heading.textContent = `${result.candidates.length} reachable candidate${result.candidates.length === 1 ? '' : 's'}; choose one to verify with credentials.`
    discoveryResults.append(heading)
    for (const candidate of result.candidates) {
      const option = document.createElement('button')
      option.type = 'button'
      option.className = 'discovery-candidate'
      const apiAvailable = candidate.ports.includes(8728)
      option.textContent = `${candidate.host} · ${apiAvailable ? 'RouterOS API 8728' : 'HTTPS/REST 443'} · unverified · select to pair`
      option.disabled = !apiAvailable && !candidate.restAvailable
      option.addEventListener('click', () => {
        document.querySelector('#router-url').value = `https://${candidate.host}`
        document.querySelector('#router-user').focus()
      })
      discoveryResults.append(option)
    }
  } catch (error) {
    discoveryResults.textContent = error instanceof Error ? error.message : 'Local network discovery failed. Enter the router URL manually.'
  } finally {
    button.disabled = false
  }
})

function showSuccess() {
  setupCard.hidden = true
  successCard.hidden = false
}

connectButton.addEventListener('click', async () => {
  message.textContent = ''
  connectButton.disabled = true
  connectButton.textContent = 'Connecting...'
  try {
    await window.matrixConnector.connect({
      setupCode: document.querySelector('#setup-code').value,
      routerApiUrl: document.querySelector('#router-url').value,
      routerUsername: document.querySelector('#router-user').value,
      routerPassword: document.querySelector('#router-password').value,
      allowSelfSigned: true,
    })
    showSuccess()
    document.querySelector('#connection-error').textContent = ''
  } catch (error) {
    const text = error instanceof Error ? error.message : 'Connection failed.'
    if (/already used|revoked or has expired/i.test(text)) {
      message.innerHTML = 'This setup code was already used. <button type="button" id="new-code">Generate a fresh code in Router Management</button>'
      document.querySelector('#new-code')?.addEventListener('click', () => window.matrixConnector.openExternal('https://matrixx.co.ke/matrix-portal?section=routers'))
    } else {
      message.textContent = text
    }
  } finally {
    connectButton.disabled = false
    connectButton.textContent = 'Connect securely'
  }
})

document.querySelector('#open-matrix').addEventListener('click', () => window.matrixConnector.openExternal('https://matrixx.co.ke/matrix-portal?section=routers'))
document.querySelector('#help').addEventListener('click', () => window.matrixConnector.openExternal('https://matrixx.co.ke/matrix-portal?section=support'))
document.querySelector('#retry').addEventListener('click', async () => {
  document.querySelector('#connection-error').textContent = 'Reconnecting to your router and MATRIX…'
  await window.matrixConnector.retry()
})
document.querySelector('#remove').addEventListener('click', async () => {
  if (!window.confirm('Remove this connector from this computer and revoke its MATRIX credentials?')) return
  await window.matrixConnector.remove()
  successCard.hidden = true
  setupCard.hidden = false
  message.textContent = 'Connector removed. Pair again from MATRIX to reconnect.'
})

function renderStatus(status) {
  if (status.connected) {
    showSuccess()
    document.querySelector('#connection-title').textContent = 'Router and MATRIX connected'
    document.querySelector('#connection-detail').textContent = 'Verified RouterOS communication and authenticated MATRIX heartbeat. Reconnection and startup after sign-in are enabled.'
    document.querySelector('#connection-error').textContent = ''
  } else if (status.running || status.stage) {
    progress.textContent = status.stage ?? 'Connector is running; checking the router and MATRIX heartbeat…'
    if (successCard.hidden) connectButton.disabled = true
    else if (status.lastError) document.querySelector('#connection-error').textContent = `${status.lastError} Retrying automatically.`
  } else if (status.lastError) {
    message.textContent = status.lastError
    connectButton.disabled = false
  }
}

window.matrixConnector.onStatus(renderStatus)
window.matrixConnector.status().then(renderStatus)
window.matrixConnector.version().then((version) => { document.querySelector('#version').textContent = `MATRIX Connector ${version}` })
window.matrixConnector.readClipboard().then((text) => {
  const setupCode = text?.trim().toUpperCase() ?? ''
  if (/^[A-Z0-9]{10}$/.test(setupCode) || /^MXA-[A-F0-9]{24}\|[A-Za-z0-9_-]{40,100}$/.test(setupCode)) document.querySelector('#setup-code').value = setupCode
})

document.querySelector('#discover').click()
