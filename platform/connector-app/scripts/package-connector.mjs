import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const appDirectory = path.resolve(scriptDirectory, '..')
const packageMetadata = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(appDirectory, 'package.json'), 'utf8'))
const version = packageMetadata.version
const outputDirectory = process.env.MATRIX_CONNECTOR_OUTPUT ? path.resolve(process.env.MATRIX_CONNECTOR_OUTPUT) : path.join(appDirectory, 'dist')
const stageDirectory = await mkdtemp(path.join(tmpdir(), 'matrix-connector-stage-'))

try {
  await mkdir(path.join(stageDirectory, 'renderer'), { recursive: true })
  await cp(path.join(appDirectory, 'main.cjs'), path.join(stageDirectory, 'main.cjs'))
  await cp(path.join(appDirectory, 'preload.cjs'), path.join(stageDirectory, 'preload.cjs'))
  await cp(path.join(appDirectory, 'connector.cjs'), path.join(stageDirectory, 'connector.cjs'))
  await cp(path.join(appDirectory, 'routeros-probe.cjs'), path.join(stageDirectory, 'routeros-probe.cjs'))
  await cp(path.join(appDirectory, 'renderer'), path.join(stageDirectory, 'renderer'), { recursive: true })
  await cp(path.join(appDirectory, 'pairing.json'), path.join(stageDirectory, 'pairing.json'))
  await cp(path.resolve(appDirectory, '../public/images/logo1.png'), path.join(stageDirectory, 'matrix-tray.png'))

  const stagedPackage = {
    name: 'matrix-router-connector-app',
    version,
    private: true,
    main: 'main.cjs',
    homepage: 'https://matrixx.co.ke/mikrotik-management',
    author: { name: 'MATRIX Platform' },
    devDependencies: { electron: '39.8.10' },
    build: {
      appId: 'co.ke.matrixx.routerconnector',
      productName: 'MATRIX Router Connector',
      directories: { output: outputDirectory },
      files: ['main.cjs', 'preload.cjs', 'renderer/**/*', 'pairing.json'],
      extraResources: [
        { from: 'connector.cjs', to: 'connector.cjs' },
        { from: 'routeros-probe.cjs', to: 'routeros-probe.cjs' },
        { from: 'matrix-tray.png', to: 'matrix-tray.png' },
      ],
      win: { target: [{ target: 'nsis', arch: ['x64'] }], artifactName: 'MATRIX-Connector-Setup-${version}.${ext}' },
      nsis: { oneClick: true, perMachine: false, allowElevation: true, createDesktopShortcut: true, createStartMenuShortcut: true },
      linux: { target: [{ target: 'AppImage', arch: ['x64'] }, { target: 'deb', arch: ['x64'] }], category: 'Network;Internet', maintainer: 'MATRIX Platform', artifactName: 'MATRIX-Connector-${version}-${os}-${arch}.${ext}' },
      npmRebuild: false,
    },
  }
  await writeFile(path.join(stageDirectory, 'package.json'), JSON.stringify(stagedPackage, null, 2))

  const builderCli = path.join(appDirectory, 'node_modules', 'electron-builder', 'cli.js')
  const target = process.argv[2] ?? 'win'
  const platforms = target === 'all' ? ['--win', 'nsis', '--linux', 'AppImage', 'deb'] : target === 'linux' || target === 'deb' ? ['--linux', 'deb'] : target === 'appimage' ? ['--linux', 'AppImage'] : ['--win', 'nsis']
  const result = spawnSync(process.execPath, [builderCli, ...platforms], { cwd: stageDirectory, stdio: 'inherit', env: { ...process.env, ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES: 'true' } })
  if (result.error) throw result.error
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1
  } else {
    const publicDirectory = path.resolve(appDirectory, '../public')
    await mkdir(publicDirectory, { recursive: true })
    const artifacts = target === 'all'
      ? [
          [`MATRIX-Connector-Setup-${version}.exe`, 'MATRIX-Connector-Setup.exe'],
          [`MATRIX-Connector-${version}-linux-amd64.deb`, `MATRIX-Connector-${version}-linux-amd64.deb`],
          [`MATRIX-Connector-${version}-linux-x86_64.AppImage`, `MATRIX-Connector-${version}-linux-x86_64.AppImage`],
        ]
      : target === 'linux' || target === 'deb'
        ? [[`MATRIX-Connector-${version}-linux-amd64.deb`, `MATRIX-Connector-${version}-linux-amd64.deb`]]
        : target === 'appimage'
          ? [[`MATRIX-Connector-${version}-linux-x86_64.AppImage`, `MATRIX-Connector-${version}-linux-x86_64.AppImage`]]
          : [[`MATRIX-Connector-Setup-${version}.exe`, 'MATRIX-Connector-Setup.exe']]
    for (const [artifactName, publicName] of artifacts) {
      await cp(path.join(outputDirectory, artifactName), path.join(publicDirectory, publicName))
    }
  }
} finally {
  await rm(stageDirectory, { recursive: true, force: true })
}