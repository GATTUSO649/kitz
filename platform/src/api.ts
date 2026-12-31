export const marketplaceUnavailableEvent = 'markethub:service-unavailable'

export async function marketplaceFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    const headers = new Headers(init?.headers)
    const matrixSession = window.sessionStorage.getItem('matrix_session_token')
    if (matrixSession && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${matrixSession}`)
    const response = await fetch(input, { ...init, headers })
    if (response.status >= 500 && response.status <= 599) window.dispatchEvent(new Event(marketplaceUnavailableEvent))
    return response
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      window.dispatchEvent(new Event(marketplaceUnavailableEvent))
    }
    throw error
  }
}