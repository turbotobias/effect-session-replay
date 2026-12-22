/**
 * The conformance suites' own parts, the Effect way (v0.8.5): what a check reads of a response it
 * decodes with a Schema, what it writes as JSON it encodes with one, and the untouched check's
 * walk of a product's files, as before.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import {
  CONFORMANCE_ID,
  Check,
  HealthCount,
  ProbeChunks,
  SQL_ID,
  body_as,
  conformance,
  failures,
  found_json,
  says_every,
} from '../src/conformance'
import { MARKS_CONFORMANCE_ID, conformance_marks } from '../src/conformance-marks'
import { check } from '../src/conformance/check'
import {
  ErrorUntouched,
  MANIFEST,
  MANIFEST_ROOTS,
  PIN,
  UntouchedOptions,
  files_under,
  hash_of,
  ignored_by_git,
  untouched,
  untouched_problems,
} from '../src/conformance/untouched'
import { WORDS_EN } from '../src/seams'
import { SAMPLE_MARKS_PRODUCT, SAMPLE_PRODUCT } from '../src/testing'

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

describe('a check’s parts', () => {
  it('says_every: each key the English says, each with a word', () => {
    const english = { hidden: 'Hidden', replay: 'Replay' }
    assert.isTrue(says_every(english)({ hidden: 'Skjult', replay: 'Avspilling', more: 'x' }))
    assert.isFalse(says_every(english)({ hidden: 'Skjult' }), 'a key missing')
    assert.isFalse(says_every(english)({ hidden: 'Skjult', replay: '  ' }), 'only spaces')
    assert.isFalse(says_every(english)({ hidden: 'Skjult', replay: 5 }), 'not words')
    assert.isTrue(says_every({})({}))
  })

  it('found_json writes what a check found as JSON.stringify did', () => {
    const found = { plan: 'pro', n: [1, 'x', null], deep: { a: true } }
    assert.strictEqual(found_json(found), '{"plan":"pro","n":[1,"x",null],"deep":{"a":true}}')
    assert.strictEqual(found_json({}), '{}')
  })

  it.effect('body_as: the body decoded, none for one that is not JSON or not the shape', () =>
    Effect.gen(function* () {
      const counted = yield* body_as(HealthCount)(new Response('{"undrawn":0}'))
      assert.deepStrictEqual(counted, Option.some({ undrawn: 0 }))
      const not_json = yield* body_as(HealthCount)(new Response('not json'))
      assert.isTrue(Option.isNone(not_json))
      const not_a_count = yield* body_as(HealthCount)(new Response('{"undrawn":"0"}'))
      assert.isTrue(Option.isNone(not_a_count))
      const bytes = new Uint8Array([0x1f, 0x8b, 0, 255])
      const chunks = yield* body_as(ProbeChunks)(new Response('{"chunks":["H4sA/w=="]}'))
      assert.deepStrictEqual(Option.map(chunks, (taken) => Arr.map(taken.chunks, (chunk) => [...chunk])), Option.some([[...bytes]]))
      const not_base64 = yield* body_as(ProbeChunks)(new Response('{"chunks":["%%%"]}'))
      assert.isTrue(Option.isNone(not_base64), 'not base64')
    }),
  )

  it('failures: one line for each check that did not pass, with what it found', () => {
    const checks = [
      { name: 'a', ok: true },
      { name: 'b', ok: false },
      { name: 'c', ok: false, detail: 'answered 500' },
    ]
    assert.isTrue(Arr.every(checks, (check) => Schema.is(Check)(check)))
    assert.deepStrictEqual(failures(checks), ['b', 'c — answered 500'])
  })

  it('the ids the suites write under are no tab’s', () => {
    assert.match(CONFORMANCE_ID, /^[0-9a-f]{32}$/)
    assert.match(MARKS_CONFORMANCE_ID, /^[0-9a-f-]{36}$/)
    assert.strictEqual(SQL_ID, '8'.repeat(32))
  })

  it.effect('both suites pass against the sample products', () =>
    Effect.gen(function* () {
      const log = yield* conformance(SAMPLE_PRODUCT)
      assert.deepStrictEqual(failures(log), [])
      const marks = yield* conformance_marks(SAMPLE_MARKS_PRODUCT)
      assert.deepStrictEqual(failures(marks), [])
    }),
  )
})

describe('a check that fails says what it asked, what it expected and what came back', () => {
  const failed = (lines: ReadonlyArray<string>, name: string) =>
    Option.getOrThrow(Arr.findFirst(lines, (line) => line.startsWith(name)))

  it('check: what is named must be equal; the rest is there to be read', () => {
    assert.deepStrictEqual(check('a', 'b', { n: [1], o: { x: 1 } }, { n: [1], o: { x: 1 }, more: 2 }), { name: 'a', ok: true })
    assert.deepStrictEqual(check('a', 'the store', { kept: 0 }, { kept: 2, status: 204 }), {
      name: 'a',
      ok: false,
      detail: 'asked the store; expected {"kept":0}; came back {"kept":2,"status":204}',
    })
    const long = check('a', 'b', { text: 'short' }, { text: 'x'.repeat(10_000) })
    assert.isBelow(long.detail?.length ?? 0, 1_000, 'a long find is cut')
  })

  it.effect('a Worker that answers 500: each check that asked it says the request, the status and the body', () =>
    Effect.gen(function* () {
      const broken = {
        ...SAMPLE_PRODUCT,
        door: (admits: boolean) => ({
          ...SAMPLE_PRODUCT.door(admits),
          fetch: () => Promise.resolve(new Response('{"error":"no table"}', { status: 500 })),
        }),
      }
      const checks = yield* conformance(broken)
      assert.lengthOf(checks, 25, 'every check is still made')
      const forgets = failed(failures(checks), 'ingest: a tab forgets')
      assert.match(forgets, /asked POST \/\S+\/forget\?started=\d+; expected \{"status":204,"kept":0\}; came back \{"status":500,/)
      assert.include(forgets, 'no table')
      assert.include(failed(failures(checks), 'store: the visit is listed'), '"stopped":"ErrorReplays')
    }),
  )

  it.effect('a Worker or a bucket that throws is a failed check that says what it threw, never the end of the run', () =>
    Effect.gen(function* () {
      const threw = () => Promise.reject(new TypeError('no such binding: DB'))
      const log = yield* conformance({ ...SAMPLE_PRODUCT, door: (admits) => ({ ...SAMPLE_PRODUCT.door(admits), fetch: threw }) })
      assert.lengthOf(log, 25)
      assert.include(failed(failures(log), 'ingest: two chunks sent'), 'no such binding: DB')
      assert.include(failed(failures(log), 'health:'), 'no such binding: DB')
      const marks = yield* conformance_marks({
        ...SAMPLE_MARKS_PRODUCT,
        door: (admits) => {
          const door = SAMPLE_MARKS_PRODUCT.door(admits)
          return { ...door, bucket: { ...door.bucket, get: threw, list: threw } }
        },
      })
      assert.lengthOf(marks, 30)
      assert.include(failed(failures(marks), 'ingest: a gzipped chunk is kept'), 'no such binding: DB')
      assert.include(failed(failures(marks), 'ingest: an empty chunk'), 'no such binding: DB')
    }),
  )

  it.effect('the gate and the words name the page, and the language and its missing word', () =>
    Effect.gen(function* () {
      const checks = yield* conformance({
        ...SAMPLE_PRODUCT,
        private_pages: ['/console', '/open'],
        words: [WORDS_EN, { ...WORDS_EN, play: ' ' }],
      })
      const lines = failures(checks)
      assert.lengthOf(lines, 2)
      assert.include(failed(lines, 'gate: never records a private page'), '"path":"/open","expected":"private","came":"recorded"')
      const words = failed(lines, 'words: every key')
      assert.include(words, '"language":2')
      assert.include(words, 'play')
    }),
  )
})

describe('untouched’s walk', () => {
  const tree = () => {
    const root = mkdtempSync(join(tmpdir(), 'effect-domain-untouched-'))
    write(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    write(join(root, '.gitignore'), '# built\ndist/\n/apps/web/public/v/\n*.log/\n!keep/\nnode_modules\n')
    write(join(root, 'apps', 'web', 'package.json'), found_json({ name: 'web' }))
    write(join(root, 'apps', 'web', '.gitignore'), 'cache/\n')
    write(join(root, 'apps', 'web', 'src', 'b.ts'), 'b')
    write(join(root, 'apps', 'web', 'src', 'a.ts'), 'a')
    write(join(root, 'apps', 'web', 'src', 'deep', 'c.ts'), 'c')
    write(join(root, 'apps', 'web', 'skipped', 'd.ts'), 'd')
    return { root, web: join(root, 'apps', 'web') }
  }

  it('files_under: every file, sorted, relative to the root, a skipped folder left out', () => {
    const { web } = tree()
    assert.deepStrictEqual(files_under(web, 'src'), ['src/a.ts', 'src/b.ts', 'src/deep/c.ts'])
    assert.deepStrictEqual(files_under(web, '.', (name) => name === 'skipped' || name === 'deep'), [
      '.gitignore',
      'package.json',
      'src/a.ts',
      'src/b.ts',
    ])
    assert.deepStrictEqual(files_under(web, 'missing'), [])
  })

  it('ignored_by_git: the folders each .gitignore up to the repository names, and only those', () => {
    const { web } = tree()
    const ignored = ignored_by_git(web)
    assert.isTrue(ignored('public/v/guest.js'), 'anchored at the repository, under the package')
    assert.isTrue(ignored('dist/a.js') && ignored('src/dist/a.js'), 'any folder of the name')
    assert.isTrue(ignored('cache/x'), 'the package’s own')
    assert.isFalse(ignored('src/a.ts'))
    assert.isFalse(ignored('dist'), 'a file of the name is not the folder')
    assert.isFalse(ignored('node_modules/x/a.js'), 'a line that is not a folder’s is left alone')
  })

  it('hash_of is the file’s SHA-256, as release.mjs writes it in MANIFEST.json', () => {
    const { web } = tree()
    assert.strictEqual(hash_of(join(web, 'src', 'a.ts')), 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb')
    assert.strictEqual(MANIFEST, 'MANIFEST.json')
    assert.deepStrictEqual(MANIFEST_ROOTS, ['src', 'dist'])
    assert.isTrue(PIN.test('github:turbotobias/effect-session-replay#v0.8.4'))
  })

  it.effect('untouched_problems names a missing pin; untouched fails as ErrorUntouched where there is no package', () =>
    Effect.gen(function* () {
      const { web } = tree()
      const options = yield* Schema.decodeEffect(UntouchedOptions)({ package_dir: web, candidate: 'none' })
      assert.match(Arr.join(untouched_problems(options), '\n'), /the pin is missing/)
      const error = yield* Effect.flip(untouched({ package_dir: join(web, 'nowhere') }))
      assert.isTrue(Schema.is(ErrorUntouched)(error) && error._tag === 'ErrorUntouched')
      assert.strictEqual(error.path, join(web, 'nowhere', 'package.json'), 'it names the file')
      assert.include(error.message, error.path)
    }),
  )

  it.effect('a manifest or a package.json that does not decode is a failure that names the file', () =>
    Effect.gen(function* () {
      const { web } = tree()
      const listing = join(web, 'node_modules', 'effect-session-replay', MANIFEST)
      write(listing, '{"version":1}')
      const at_manifest = yield* Effect.flip(untouched({ package_dir: web, candidate: 'none' }))
      assert.strictEqual(basename(dirname(at_manifest.path)), 'effect-session-replay')
      assert.strictEqual(basename(at_manifest.path), MANIFEST)
      write(join(web, 'package.json'), 'not json')
      const at_package = yield* Effect.flip(untouched({ package_dir: web, candidate: 'none' }))
      assert.strictEqual(at_package.path, join(web, 'package.json'))
      assert.throws(() => untouched_problems({ package_dir: web, candidate: 'none' }), join(web, 'package.json'))
    }),
  )
})
