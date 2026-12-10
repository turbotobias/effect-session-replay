/**
 * The conformance suites' own parts, the Effect way (v0.8.5): what a check reads of a response it
 * decodes with a Schema, what it writes as JSON it encodes with one, and the untouched check's
 * walk of a product's files, as before.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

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
    assert.strictEqual(found_json(found), JSON.stringify(found))
    assert.strictEqual(found_json({}), '{}')
  })

  it.effect('body_as: the body decoded, none for one that is not JSON or not the shape', () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* body_as(HealthCount)(new Response('{"undrawn":0}')), Option.some({ undrawn: 0 }))
      assert.isTrue(Option.isNone(yield* body_as(HealthCount)(new Response('not json'))))
      assert.isTrue(Option.isNone(yield* body_as(HealthCount)(new Response('{"undrawn":"0"}'))))
      const bytes = new Uint8Array([0x1f, 0x8b, 0, 255])
      const chunks = yield* body_as(ProbeChunks)(new Response(JSON.stringify({ chunks: [btoa(String.fromCharCode(...bytes))] })))
      assert.deepStrictEqual(Option.map(chunks, (taken) => taken.chunks.map((chunk) => [...chunk])), Option.some([[...bytes]]))
      assert.isTrue(Option.isNone(yield* body_as(ProbeChunks)(new Response('{"chunks":["%%%"]}'))), 'not base64')
    }),
  )

  it('failures: one line for each check that did not pass, with what it found', () => {
    const checks = [
      { name: 'a', ok: true },
      { name: 'b', ok: false },
      { name: 'c', ok: false, detail: 'answered 500' },
    ]
    assert.isTrue(checks.every(Schema.is(Check)))
    assert.deepStrictEqual(failures(checks), ['b', 'c — answered 500'])
  })

  it('the ids the suites write under are no tab’s', () => {
    assert.match(CONFORMANCE_ID, /^[0-9a-f]{32}$/)
    assert.match(MARKS_CONFORMANCE_ID, /^[0-9a-f-]{36}$/)
    assert.strictEqual(SQL_ID, '8'.repeat(32))
  })

  it.effect('both suites pass against the sample products', () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(failures(yield* conformance(SAMPLE_PRODUCT)), [])
      assert.deepStrictEqual(failures(yield* conformance_marks(SAMPLE_MARKS_PRODUCT)), [])
    }),
  )
})

describe('untouched’s walk', () => {
  const tree = () => {
    const root = mkdtempSync(join(tmpdir(), 'effect-domain-untouched-'))
    write(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    write(join(root, '.gitignore'), '# built\ndist/\n/apps/web/public/v/\n*.log/\n!keep/\nnode_modules\n')
    write(join(root, 'apps', 'web', 'package.json'), JSON.stringify({ name: 'web' }))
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

  it('untouched_problems names a missing pin; untouched fails as ErrorUntouched where there is no package', () =>
    Effect.gen(function* () {
      const { web } = tree()
      const options = Schema.decodeUnknownSync(UntouchedOptions)({ package_dir: web, candidate: 'none' })
      assert.match(untouched_problems(options).join('\n'), /the pin is missing/)
      const exit = yield* Effect.exit(untouched({ package_dir: join(web, 'nowhere') }))
      assert.isTrue(Exit.isFailure(exit))
      assert.isTrue(Exit.findErrorOption(exit).pipe(Option.exists((error) => error instanceof ErrorUntouched && error._tag === 'ErrorUntouched')))
    }).pipe(Effect.runPromise))
})
