import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

export function PaymentWaitState({ title = 'Waiting for M-PESA confirmation', message = 'Approve the payment prompt on your phone. We are verifying the transaction securely.', seconds = 90, onExpire }: { title?: string; message?: string; seconds?: number; onExpire?: () => void }) {
  const [remainingSeconds, setRemainingSeconds] = useState(seconds)
  const onExpireRef = useRef(onExpire)

  useEffect(() => { onExpireRef.current = onExpire }, [onExpire])
  useEffect(() => {
    setRemainingSeconds(seconds)
    const deadline = Date.now() + seconds * 1000
    const timer = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemainingSeconds(next)
      if (next === 0) {
        window.clearInterval(timer)
        onExpireRef.current?.()
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [seconds])

  const countdown = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`
  return <div className="payment-wait-state" role="status" aria-live="polite">
    <LoaderCircle size={30} aria-hidden="true" />
    <span className="payment-wait-kicker">SECURE PAYMENT</span>
    <strong>{title}</strong>
    <p>{message}</p>
    <span className="payment-wait-countdown" aria-label={`${remainingSeconds} seconds remaining`}>{countdown}</span>
  </div>
}