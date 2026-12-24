#!/usr/bin/env node
/**
 * The iPhone recorder tried on a simulator, with the core's own server and viewer (`swift/Trial`).
 *
 *   node scripts/app-trial.mjs --sim <udid>            prove that nothing kept back is sent, and that off is off
 *   node scripts/app-trial.mjs --sim <udid> --measure  what recording costs, on a screen that never rests and a still one
 *   node scripts/app-trial.mjs --serve [port]          the server and the viewer alone: any app's visits, played
 *
 * The proof looks for each word of `KEPT_BACK` in every byte that was sent, and by eye (Vision) in every picture in
 * it. That the words were on the screen is checked too, and that an app which marks its whole screen shown is caught:
 * a proof that could not fail proves nothing.
 */
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'

import { build } from 'esbuild'

import { folder_bucket, middleware } from '../dist/node.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, '.scratch', 'app-trial')
const APP = 'dev.session-replay.trial'
const run = promisify(execFile)
const args = process.argv.slice(2)
const told = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** On the trial's screen, and somebody's own: none of these words may ever leave the phone. */
const KEPT_BACK = [
  'Wilhelmina', 'Aldous', '081 234 5678', '0812345678', 'Thistle', 'Hawthorn', 'Juniper', 'Rowan', 'Typedname', 'Quill', 'hunter2secret',
  'Notesfield', 'Marigold', 'Clover', 'Sorrel', 'Yarrow', 'Heather', 'Mallow', 'Tansy', 'Saffron', 'Bramble', 'Foxglove', 'Larkspur',
  'Cypress',
]
/** The app's own words, marked shown: they must arrive. */
const SHOWN = ['Save changes', 'Customer', 'Delivery address', 'Close this', 'Uikit own', 'Printed slip', 'Tabbed Fern', 'Second Tab']

/* ── The server and the viewer ───────────────────────────────────────────── */

const serve = async (port, fresh = true, folder = 'visits') => {
  mkdirSync(OUT, { recursive: true })
  const visits = join(OUT, folder)
  if (fresh) rmSync(visits, { recursive: true, force: true })
  const page = await build({
    stdin: { contents: "import { viewer } from './src/viewer'\nviewer(document.body, { endpoint: '/api' })", resolveDir: ROOT, loader: 'ts' },
    bundle: true, format: 'esm', write: false, logLevel: 'warning',
  })
  const door = middleware({ bucket: folder_bucket(visits), watch: () => true })
  const measured = []
  const asked = []
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    if (request.url === '/measured') {
      const parts = []
      request.on('data', (part) => parts.push(part))
      request.on('end', () => {
        measured.push(JSON.parse(Buffer.concat(parts).toString()))
        response.writeHead(204).end()
      })
      return
    }
    if (request.url === '/page.js') return void response.writeHead(200, { 'content-type': 'text/javascript' }).end(page.outputFiles[0].text)
    door(request, response, () =>
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end('<!doctype html><title>Visits</title><body style="margin:0;height:100vh"><script type="module" src="/page.js"></script>'),
    )
  })
  await new Promise((done) => server.listen(port, '127.0.0.1', done))
  return { origin: `http://127.0.0.1:${server.address().port}`, visits, measured, asked, server }
}

/* ── The app ─────────────────────────────────────────────────────────────── */

/** Compile `out` from `from`, unless it is newer than all of them. */
const swiftc = async (out, from, ...said) => {
  if (existsSync(out) && from.every((file) => statSync(file).mtimeMs < statSync(out).mtimeMs)) return
  await run('xcrun', [...said, '-O', '-o', out, ...from.filter((file) => file.endsWith('.swift'))], { maxBuffer: 1 << 26 }).catch((error) => {
    process.stderr.write(error.stderr.split('\n').filter((line) => /error:/.test(line)).join('\n') + '\n')
    process.exit(1)
  })
}

const built = async () => {
  const [app, lib] = [join(OUT, 'Trial.app'), join(OUT, 'lib')]
  mkdirSync(app, { recursive: true })
  mkdirSync(lib, { recursive: true })
  const common = ['--sdk', 'iphonesimulator', 'swiftc', '-swift-version', '6', '-target', 'arm64-apple-ios17.0-simulator', '-parse-as-library']
  const sources = join(ROOT, 'swift', 'Sources', 'SessionReplay')
  const files = readdirSync(sources).map((name) => join(sources, name))
  const eye = swiftc(join(OUT, 'read-words'), [join(ROOT, 'swift', 'Trial', 'read-words.swift')], 'swiftc')
  const made = join(lib, 'libSessionReplay.a')
  await swiftc(
    made, files, ...common, '-wmo', '-module-name', 'SessionReplay', '-emit-library', '-static', '-emit-module', '-emit-module-path',
    join(lib, 'SessionReplay.swiftmodule'),
  )
  await swiftc(join(app, 'Trial'), [join(ROOT, 'swift', 'Trial', 'Trial.swift'), made], ...common, '-I', lib, '-L', lib, '-lSessionReplay')
  const info = {
    CFBundleIdentifier: APP, CFBundleExecutable: 'Trial', CFBundleName: 'Trial', CFBundlePackageType: 'APPL', CFBundleShortVersionString: '1.0',
    CFBundleVersion: '1', MinimumOSVersion: '17.0', UILaunchScreen: {}, UIDeviceFamily: [1], LSRequiresIPhoneOS: true,
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true }, UIApplicationSceneManifest: { UIApplicationSupportsMultipleScenes: false },
  }
  writeFileSync(join(app, 'Info.json'), JSON.stringify(info))
  execFileSync('plutil', ['-convert', 'xml1', join(app, 'Info.json'), '-o', join(app, 'Info.plist')])
  rmSync(join(app, 'Info.json'))
  await eye
  return app
}

const sim = told('--sim')
const simctl = (...said) => run('xcrun', ['simctl', ...said])
const launch = (origin, screen, record, seconds, ...more) =>
  simctl('launch', '--terminate-running-process', sim, APP, '-screen', screen, '-record', record ? 'YES' : 'NO', '-to', `${origin}/api`, '-measured', `${origin}/measured`, '-seconds', String(seconds), ...more)

/** Everything a visit sent, as the server kept it: its chunks unzipped, its heads. */
const sent = (visits) => {
  const names = existsSync(visits) ? readdirSync(visits).filter((name) => !name.startsWith('.')) : []
  const chunks = names.filter((name) => name.endsWith('.bin')).map((name) => readFileSync(join(visits, name))).filter((bytes) => bytes.length > 0)
  const texts = chunks.map((bytes) => (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString('utf8'))
  return { texts, heads: names.filter((name) => name.endsWith('.json')).map((name) => readFileSync(join(visits, name), 'utf8')), names }
}

const read_in = (files) =>
  files.length === 0 ? [] : execFileSync(join(OUT, 'read-words'), files, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').map((line) => JSON.parse(line))
const bare = (text) => text.toLowerCase().replaceAll(/[^a-z0-9]/g, '')

/** All that came, as text and as an eye reads its pictures. */
const told_of = (visits, asked, name) => {
  const { texts, heads, names } = sent(visits)
  const all = [...texts, ...heads, ...names, ...asked].join('\n')
  const pictures = [...new Set([...all.matchAll(/data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)/g)].map(([, kind, data]) => `${kind},${data}`))]
  const files = pictures.map((one, at) => {
    const [kind, data] = one.split(',')
    const file = join(OUT, `${name}-${at}.${kind}`)
    writeFileSync(file, Buffer.from(data, 'base64'))
    return file
  })
  const plain = bare(all.replaceAll(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, ''))
  const words = read_in(files)
  const read = bare(words.flatMap((one) => one.words).join(' '))
  const light = bare(words.flatMap((one) => one.light).join(' '))
  return { chunks: texts.length, pictures: files.length, plain, read, light, leaked: KEPT_BACK.filter((word) => plain.includes(bare(word)) || read.includes(bare(word))) }
}

const prove = async () => {
  const { origin, visits, asked, server } = await serve(0)
  const leaky = await serve(0, true, 'leaky')
  const app = await built()
  await simctl('install', sim, app)
  const wrong = []
  // Left for another app: what is left goes at once, and a busy Mac takes its time over it.
  const leave = async (asked) => {
    const before = asked.length
    await simctl('launch', sim, 'com.apple.Preferences')
    for (let tries = 0; tries < 60 && asked.length === before; tries += 1) await wait(500)
    await wait(3_000)
  }
  // Off first: nothing of the recorder's may be asked for.
  await launch(origin, 'names', false, 600)
  await wait(4_000)
  await simctl('launch', sim, 'com.apple.Preferences')
  await wait(10_000)
  if (asked.length > 0) wrong.push(`off, and it asked for ${asked.join(', ')}`)
  await launch(origin, 'names', true, 600)
  await wait(7_000)
  const seen = join(OUT, 'screen.png')
  await simctl('io', sim, 'screenshot', seen)
  await wait(2_000)
  await leave(asked)
  await launch(leaky.origin, 'names', true, 600, '-leaky', 'YES')
  await wait(7_000)
  await leave(leaky.asked)
  await simctl('terminate', sim, APP).catch(() => undefined)
  server.close()
  leaky.server.close()

  const came = told_of(visits, asked, 'picture')
  const { chunks: leaky_chunks, leaked: caught } = told_of(leaky.visits, leaky.asked, 'leaky')
  const on_screen = bare(read_in([seen]).flatMap((one) => one.words).join(' '))
  for (const word of came.leaked) wrong.push(`sent: ${word}`)
  // Read as they are seen, on a light screen: white words came, and cannot be read there.
  for (const words of SHOWN) if (!came.light.includes(bare(words))) wrong.push(`marked shown, and ${came.read.includes(bare(words)) ? 'came in white' : 'never came'}: ${words}`)
  const unseen = ['Wilhelmina', 'Thistle', 'Hawthorn', 'Juniper', 'Rowan', 'Larkspur'].filter((word) => !on_screen.includes(bare(word)))
  if (unseen.length > 0) wrong.push(`never on the screen, so nothing is proved of: ${unseen.join(', ')}`)
  if (came.chunks === 0) wrong.push('no chunk came')
  if (leaky_chunks === 0) wrong.push('no chunk came of the app that shows all of it, so nothing is proved by what was not caught')
  for (const word of ['Wilhelmina', 'Aldous', '081 234 5678', 'Thistle']) if (!caught.includes(word)) wrong.push(`an app that shows all of it was not caught by: ${word}`)
  // What a person typed is kept back even then, and what the app took back.
  for (const word of ['Typedname', 'Quill', 'hunter2secret', 'Notesfield', 'Saffron', 'Rowan', 'Cypress']) if (caught.includes(word)) wrong.push(`kept back whatever the app says, and sent: ${word}`)
  process.stdout.write(`${came.chunks} chunks, ${came.pictures} pictures, ${KEPT_BACK.length} words looked for; ${caught.length} caught in an app that marks all of it shown\n`)
  for (const one of wrong) process.stdout.write(`WRONG  ${one}\n`)
  if (wrong.length > 0) process.exitCode = 1
  else process.stdout.write('Nothing kept back was sent; all that is shown came; off asked for nothing.\n')
}

const measure = async () => {
  const { origin, measured, server } = await serve(0)
  await simctl('install', sim, await built())
  const rows = []
  for (const screen of told('--only') === undefined ? ['busy', 'still'] : [told('--only')]) {
    for (const record of [false, true]) {
      await launch(origin, screen, record, 12)
      const had = measured.length
      for (let at = 0; at < 60 && measured.length === had; at++) await wait(1_000)
      rows.push({ screen, record, ...measured.at(-1) })
    }
  }
  await simctl('terminate', sim, APP).catch(() => undefined)
  server.close()
  for (const row of rows) process.stdout.write(`${JSON.stringify(row, (_, value) => (typeof value === 'number' ? Math.round(value * 100) / 100 : value))}\n`)
}

if (args.includes('--serve')) {
  const { origin } = await serve(Number(told('--serve') ?? 5298), false, 'served')
  process.stdout.write(`${origin}\n`)
} else if (sim === undefined) {
  process.stderr.write('Which simulator? --sim <udid> (xcrun simctl list devices)\n')
  process.exitCode = 2
} else await (args.includes('--measure') ? measure() : prove())
