import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  CloudflareR2Store,
  normalizeR2Config,
} from './cloudflare-r2.mjs'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const command = process.argv[2]
  const config = normalizeR2Config(process.env)
  const store = new CloudflareR2Store({ config })

  if (command === 'download-backup') {
    const projectReference = (argument('--project') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
    const backupIdentity = (argument('--backup-id') || process.env.MARKETHUB_BACKUP_IDENTITY || '').trim().toLowerCase()
    const outputDirectory = path.resolve(argument('--output-dir') || 'r2-backup-evidence')
    const downloaded = await store.downloadBackup({ projectReference, backupIdentity, destinationDirectory: outputDirectory })
    process.stdout.write(`Downloaded verified R2 backup evidence for ${backupIdentity}.\n`)
    process.stdout.write(`Manifest: ${downloaded.manifestPath}\n`)
    process.stdout.write(`Archive: ${downloaded.archivePath}\n`)
    return
  }

  if (command === 'download-latest-recovery') {
    const projectReference = (argument('--project') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
    const backupIdentity = (argument('--backup-id') || process.env.MARKETHUB_BACKUP_IDENTITY || '').trim().toLowerCase()
    const report = await store.findLatestRecoveryReport(projectReference, backupIdentity)
    if (!report) throw new Error('No R2 recovery-verification report exists for this backup identity.')
    const outputPath = argument('--output')
    if (outputPath) {
      await fs.mkdir(path.dirname(path.resolve(outputPath)), { recursive: true, mode: 0o700 })
      await fs.writeFile(path.resolve(outputPath), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
    }
    process.stdout.write('Downloaded latest R2 recovery evidence.\n')
    return
  }

  throw new Error('Use download-backup or download-latest-recovery.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    let detail = error instanceof Error ? error.message : 'R2 backup evidence operation failed.'
    detail = detail.replace(/postgres(?:ql)?:\/\/[^\s'"<>)]+/gi, '[REDACTED DATABASE URL]')
    detail = detail.replace(/(?:password|secret|access[_ -]?key|token)=[^\s&]+/gi, '[REDACTED]')
    process.stderr.write(`${detail}\n`)
    process.exitCode = 1
  })
}
