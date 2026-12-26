import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { late } from '../src/browser/late'
import { Late } from '../src/browser/late.machine'
import { Late as Written } from '../src/browser/late.written'

describe('a part fetched late', () => {
  it.effect('never starts once it is stopped, whatever comes when', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Late, {
        start: { _tag: 'Unasked' },
        moves: { 'stopped is for good': (before, after) => before._tag !== 'Stopped' || after._tag === 'Stopped' },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )

  it('runs what came, once, and stops it once', () => {
    const said = new Array<string>()
    const comes: Array<(part: string) => void> = []
    const part = late<string>(
      (come) => void comes.push(come),
      (name) => {
        said.push(`${name} runs`)
        return () => void said.push(`${name} stops`)
      },
    )
    assert.lengthOf(comes, 0, 'nothing is fetched before it is asked for')
    part.ask()
    part.ask()
    assert.lengthOf(comes, 1)
    comes[0]?.('it')
    comes[0]?.('another')
    part.stop()
    part.stop()
    assert.deepStrictEqual(said, ['it runs', 'it stops'])
  })

  it('is stopped when it was stopped while it began', () => {
    const said = new Array<string>()
    const part = late<string>(
      (come) => come('it'),
      () => {
        part.stop()
        return () => void said.push('stops')
      },
    )
    part.ask()
    assert.deepStrictEqual(said, ['stops'])
    assert.isTrue(part.stopped())
  })

  it('is not started when it was stopped before it came', () => {
    const said = new Array<string>()
    const comes: Array<(part: string) => void> = []
    const part = late<string>(
      (come) => void comes.push(come),
      (name) => {
        said.push(name)
        return () => {}
      },
    )
    part.ask()
    part.stop()
    comes[0]?.('it')
    assert.deepStrictEqual(said, [])
  })
})
