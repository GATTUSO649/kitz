import 'dotenv/config'
import { app } from './app.js'
import { marketplaceDatabaseStartupDiagnostic, pool } from './database/connection.js'
import { startMarketplaceEmailWorker } from './modules/email/outbox.js'
import { getMarketplaceEmailProviderStatus } from './modules/email/service.js'
import { startMarketplaceExpiryWorker } from './modules/marketplace/expiry.js'
import { startMarketplaceRentalBillingWorker } from './modules/marketplace/billing.js'
import { closeRateLimitStore, connectRateLimitStore } from './security/distributed-rate-limit.js'
import { startMatrixWorker } from './modules/matrix-worker.js'

await connectRateLimitStore()
const initialDatabaseDiagnostic = await marketplaceDatabaseStartupDiagnostic()
const databaseReady = initialDatabaseDiagnostic.databaseConnected
const log = initialDatabaseDiagnostic.databaseConnected ? console.info : console.error
log('MarketHub startup database diagnostic', initialDatabaseDiagnostic)

const port = Number(process.env.PORT || 4001)
const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'
const stopEmailWorker = startMarketplaceEmailWorker()
const stopExpiryWorker = databaseReady ? startMarketplaceExpiryWorker() : () => undefined
const stopRentalBillingWorker = databaseReady ? startMarketplaceRentalBillingWorker() : () => undefined
const stopMatrixWorker = databaseReady ? startMatrixWorker() : () => undefined
console.info('MarketHub background workers initialized', {
  databaseConfigured: Boolean(pool),
  emailProvider: getMarketplaceEmailProviderStatus(),
  workersEnabled: { marketplaceEmail: Boolean(pool), listingExpiry: databaseReady, rentalBilling: databaseReady, matrixPlatform: databaseReady },
})
const server = app.listen(port, host, () => {
  console.log(`MarketHub platform API listening on ${port}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopEmailWorker()
    stopExpiryWorker()
    stopRentalBillingWorker()
    stopMatrixWorker()
    server.close(() => {
      void Promise.all([pool?.end(), closeRateLimitStore()]).finally(() => process.exit(0))
    })
  })
}