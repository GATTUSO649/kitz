export type InterfaceCounterSample = { rxBytes: number | null; txBytes: number | null; sampledAt: number }

export type InterfaceRateSample = {
  name: string
  rxBytes: number | null
  txBytes: number | null
  rxRateBps: number | null
  txRateBps: number | null
}

export function deriveInterfaceRates<T extends InterfaceRateSample>(interfaces: T[], previous: Map<string, InterfaceCounterSample>, sampledAt = Date.now()): T[] {
  return interfaces.map((item) => {
    const prior = previous.get(item.name)
    const elapsedSeconds = prior ? (sampledAt - prior.sampledAt) / 1000 : 0
    const rate = (current: number | null, old: number | null, reported: number | null) => {
      if (reported !== null) return reported
      if (current === null || old === null || elapsedSeconds <= 0 || current < old) return null
      return Math.round((current - old) / elapsedSeconds)
    }
    previous.set(item.name, { rxBytes: item.rxBytes, txBytes: item.txBytes, sampledAt })
    return { ...item, rxRateBps: rate(item.rxBytes, prior?.rxBytes ?? null, item.rxRateBps), txRateBps: rate(item.txBytes, prior?.txBytes ?? null, item.txRateBps) }
  })
}