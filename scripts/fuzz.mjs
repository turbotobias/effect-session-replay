#!/usr/bin/env node
/**
 * Is what is replayed what was on the page? Pages made up at random, changed at random (nodes put in,
 * moved, taken out; texts, attributes, styles, rules, fields, scrolls, dialogs; parts masked and left
 * out), recorded, and replayed at random moments in random order: each time the drawn page is compared
 * with the page as it stood. What it must never send is looked for in what it sent.
 *
 *   node scripts/fuzz.mjs [--seeds 16] [--from 1] [--base <checkout>] [--show 3] [--keep <folder>]
 *
 * With `--base`, another checkout records beside this one and plays both recordings, and this one plays
 * its recording: an old visit must play here as a new one does. Same seed, same page, same changes.
 * With `--keep`, what a page that failed was and what was recorded of it go into the folder: some fail
 * only on a loaded machine, once in many.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const SEEDS = Number(arg('--seeds', '16'))
const FROM = Number(arg('--from', '1'))
const SHOW = Number(arg('--show', '3'))
const BASE = arg('--base', null)
const KEEP = arg('--keep', null)
if (KEEP !== null) mkdirSync(KEEP, { recursive: true })
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined && existsSync(MAC_ENGINES)) process.env.PLAYWRIGHT_BROWSERS_PATH = MAC_ENGINES
const { chromium } = await import('playwright-core')

const bundled = (root, name) =>
  build({
    stdin: {
      contents: readFileSync(join(ROOT, 'bench', 'fuzz.ts'), 'utf8').replaceAll("'../src/", "'./"),
      resolveDir: join(root, 'src'),
      sourcefile: 'fuzz.ts',
      loader: 'ts',
    },
    define: { FUZZ_NAME: JSON.stringify(name) },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    nodePaths: [join(ROOT, 'node_modules')],
  }).then((out) => out.outputFiles[0].text)

/* ── In the page ─────────────────────────────────────────────────────────── */

const in_page = () => {
  /** A page of this seed, and the changes it goes through. */
  const made = (seed) => {
    let state = (seed * 7919 + 13) % 2147483647
    const chance = (most) => (state = (state * 48271) % 2147483647) % most
    const one = (list) => list[chance(list.length)]
    let count = 0
    const word = () => `w${(count += 1)}`
    const secret = () => `zqsecret${(count += 1)}`
    const COLOURS = ['rgb(1, 2, 3)', 'rgb(200, 30, 30)', 'rgb(9, 90, 9)', 'rgb(10, 20, 200)']
    const own = (node) => node.parentElement?.closest('[data-replay-mask],[data-replay-block],[contenteditable]') !== null && node.parentElement !== null
    const words = (parent) => (parent.closest?.('[data-replay-mask],[data-replay-block],[contenteditable]') ? secret() : word())

    const text = (parent) => parent.append(document.createTextNode(words(parent)))
    const tree = (parent, depth) => {
      const kind = chance(26)
      let element
      if (kind === 0) {
        element = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        element.setAttribute('width', '30')
        element.setAttribute('height', '10')
        const gradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
        gradient.id = word()
        element.append(gradient, document.createElementNS('http://www.w3.org/2000/svg', 'rect'))
      } else if (kind === 1) {
        element = document.createElement('div')
        element.setAttribute('data-replay-mask', '')
        element.title = secret()
        element.append(secret())
      } else if (kind === 2) {
        element = document.createElement('div')
        element.setAttribute('data-replay-block', '')
        element.className = 'left-out'
        element.innerHTML = `<b title="${secret()}">${secret()}</b><input value="${secret()}">`
      } else if (kind === 3 || kind === 4) {
        element = document.createElement('input')
        element.type = one(['text', 'checkbox', 'radio', 'password', 'button'])
        if (element.type === 'button') element.value = word()
        else if (element.type === 'text' || element.type === 'password') element.value = chance(2) ? secret() : ''
        else element.checked = chance(2) === 0
      } else if (kind === 5) {
        element = document.createElement('textarea')
        element.value = secret()
      } else if (kind === 6) {
        element = document.createElement('select')
        for (let at = 0; at < 3; at += 1) element.add(new Option(word()))
      } else if (kind === 7) {
        element = document.createElement('style')
        element.textContent = `.k${chance(9)}{color:${one(COLOURS)}} .k${chance(9)}:hover{opacity:.5} @media (min-width:1px){.k${chance(9)}{margin:${chance(9)}px}}`
      } else if (kind === 8) {
        element = document.createElement('dialog')
        element.append(word())
      } else if (kind === 9) {
        element = document.createElement('div')
        element.setAttribute('popover', '')
        element.append(word())
      } else if (kind === 10) {
        element = document.createElement('div')
        element.className = 'scrolls'
        element.innerHTML = `<div style="height:500px;width:500px">${word()}</div>`
      } else if (kind === 11) {
        element = document.createElement('p')
        element.setAttribute('contenteditable', 'true')
        element.append(secret())
      } else if (kind === 12) {
        element = document.createElement('iframe')
        element.srcdoc = `<p>${secret()}</p>`
      } else {
        element = document.createElement(one(['div', 'p', 'span', 'ul', 'section', 'a', 'button', 'h2']))
        element.className = `k${chance(9)}`
        if (chance(3) === 0) element.setAttribute('data-x', word())
        if (chance(4) === 0) element.style.color = one(COLOURS)
        const inside = depth <= 0 ? 0 : chance(5)
        parent.append(element)
        for (let at = 0; at < inside; at += 1) {
          if (chance(3) === 0) text(element)
          else tree(element, depth - 1)
        }
        if (inside === 0) text(element)
        return element
      }
      if (own(element) === false && parent.closest?.('[data-replay-mask],[contenteditable]')) return element
      parent.append(element)
      return element
    }

    const held = () => document.getElementById('app')
    const LEAF = 'style,input,textarea,select,svg,svg *,iframe,option'
    const any = (selector = '*') => {
      const all = [...held().querySelectorAll(selector)].filter((node) => !node.closest(LEAF) && !node.closest('.left-out'))
      return all.length === 0 ? held() : one(all)
    }
    const all_of = (selector) => [...held().querySelectorAll(selector)].filter((node) => node.parentElement?.closest('[data-replay-block]') === null)
    const detached = []
    const OPS = [
      () => tree(any(), 2),
      () => tree(any(), 3),
      () => {
        const at = any()
        const room = document.createElement('div')
        const node = tree(room, 1)
        if (at !== held()) at.before(node)
      },
      () => {
        const node = any()
        if (node !== held()) node.remove()
      },
      () => {
        const node = any()
        if (node === held()) return
        node.remove()
        detached.push(node)
      },
      () => {
        const node = detached.pop()
        if (node !== undefined) any().prepend(node)
      },
      // Moved, never into itself.
      () => {
        const node = any()
        const to = any()
        if (node !== held() && !node.contains(to)) to.insertBefore(node, to.childNodes[chance(to.childNodes.length + 1)] ?? null)
      },
      // Turned about.
      () => {
        const node = any()
        node.append(...[...node.childNodes].reverse())
      },
      // Moved, taken out and put back in one go, and a node made and gone.
      () => {
        const node = any()
        const { parentNode, nextSibling } = node
        if (node === held() || parentNode === null) return
        node.remove()
        parentNode.insertBefore(node, nextSibling)
        const gone = document.createElement('i')
        parentNode.append(gone)
        gone.append(word())
        gone.remove()
      },
      () => {
        const texts = []
        const walk = document.createTreeWalker(held(), 4)
        while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('style,option,textarea')) texts.push(walk.currentNode)
        for (let at = 0; at < 3 && texts.length > 0; at += 1) {
          const node = one(texts)
          node.data = words(node.parentElement)
        }
      },
      () => {
        const node = any('p,h2,span,button')
        if (node !== held()) node.textContent = words(node)
      },
      () => {
        const node = any('div,section')
        if (node !== held()) node.innerHTML = `<em>${words(node)}</em><!-- c --> <b class="k1">${words(node)}</b>`
      },
      () => (any().className = `k${chance(9)}`),
      () => any().classList.toggle('k2'),
      () => any().setAttribute(one(['data-x', 'title', 'aria-label', 'lang']), word()),
      () => any().removeAttribute(one(['data-x', 'title', 'aria-label', 'class'])),
      () => {
        const { style } = any()
        style.setProperty(one(['color', 'margin-left', 'padding']), one(['3px', 'rgb(5, 6, 7)', '']))
        style.setProperty('--y', String(chance(99)))
      },
      () => any().removeAttribute('style'),
      () => any().append(document.createComment('said'), word() === '' ? '' : document.createTextNode('')),
      () => {
        for (const field of all_of('input[type=text],input[type=password],textarea').slice(0, 3)) field.value = chance(4) === 0 ? '' : secret()
      },
      () => {
        for (const field of all_of('input[type=checkbox],input[type=radio]').slice(0, 3)) field.checked = !field.checked
      },
      () => {
        const field = all_of('input[type=text],textarea')[0]
        if (field === undefined) return
        field.value = secret()
        field.dispatchEvent(new InputEvent('input', { bubbles: true }))
      },
      () => {
        const sheet = one([...document.styleSheets])
        for (let at = 0; at < 4; at += 1) sheet.insertRule(`.k${chance(9)}{padding:${chance(9)}px}`, chance(sheet.cssRules.length + 1))
      },
      () => {
        const sheet = one([...document.styleSheets])
        if (sheet.cssRules.length > 2) sheet.deleteRule(chance(sheet.cssRules.length))
      },
      () => {
        for (const rule of one([...document.styleSheets]).cssRules) if (rule instanceof CSSMediaRule) rule.insertRule(`.k${chance(9)}{margin:${chance(9)}px}`, 0)
      },
      () => {
        const rules = [...one([...document.styleSheets]).cssRules].filter((rule) => rule instanceof CSSStyleRule)
        if (rules.length === 0) return
        const { style } = one(rules)
        for (let at = 0; at < 3; at += 1) style.setProperty('margin-top', `${chance(9)}px`)
        if (chance(3) === 0) style.removeProperty('padding')
      },
      () => {
        const style = one([...document.querySelectorAll('style')].filter((node) => !node.closest('[data-replay-block]')))
        style.textContent = `.k${chance(9)}{color:${one(COLOURS)};padding:${chance(9)}px} .k3:hover{color:red}`
      },
      () => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(`.k${chance(9)}{border:${chance(4)}px solid}`)
        document.adoptedStyleSheets = chance(2) ? [...document.adoptedStyleSheets, sheet] : [sheet]
      },
      () => {
        const sheet = document.adoptedStyleSheets[0]
        if (sheet === undefined) return
        sheet.insertRule(`.k${chance(9)}{margin-bottom:${chance(9)}px}`)
        const rule = sheet.cssRules[0]
        rule.style.setProperty('padding-top', `${chance(9)}px`)
      },
      () => {
        for (const part of all_of('.scrolls').slice(0, 2)) part.scrollTo(chance(100), chance(200))
      },
      () => scrollTo(0, chance(400)),
      () => {
        const dialog = all_of('dialog')[0]
        if (dialog === undefined) return
        if (dialog.open) dialog.close()
        else if (chance(2)) dialog.showModal()
        else dialog.show()
      },
      () => {
        const part = all_of('[popover]')[0]
        if (part?.isConnected) part.togglePopover()
      },
      () => {
        const node = any()
        if (node !== held() && node.parentElement !== null) node.replaceWith(node.cloneNode(true))
      },
      () => {
        const node = any()
        if (node !== held() && node.children.length > 0) node.replaceChildren(...[...node.childNodes].filter(() => chance(2) === 0))
      },
      () => {
        const texts = any('p,span,h2')
        const first = texts.firstChild
        if (first?.nodeType === 3 && first.data.length > 2) first.splitText(1)
      },
      () => any().normalize(),
      // A part left out from now on, or a reader's own, with something new in it at once; and no longer.
      () => {
        const node = any('div,section,p')
        if (node === held()) return
        node.setAttribute('data-replay-block', '')
        node.classList.add('left-out')
        node.prepend(secret())
      },
      () => {
        const node = all_of('.left-out')[0]
        if (node === undefined) return
        node.replaceChildren(word())
        node.classList.remove('left-out')
        node.removeAttribute('data-replay-block')
      },
      () => {
        const node = any('div,section,p')
        if (node === held()) return
        node.setAttribute(one(['data-replay-mask', 'contenteditable']), 'true')
        node.title = secret()
        node.append(secret())
      },
      () => {
        const node = any('[data-replay-mask]')
        if (node === held()) return
        // What was masked stays so until it is said again.
        node.replaceChildren(word())
        for (const name of ['title', 'data-x', 'aria-label', 'data-replay-mask']) node.removeAttribute(name)
      },
    ]
    const begin = (size) => {
      const app = held()
      for (let at = 0; at < size; at += 1) tree(app, 3)
    }
    const burst = () => {
      const some = 1 + chance(12)
      for (let at = 0; at < some; at += 1) {
        one(OPS)()
        // Words moved out of a masked part are the page's own from then on: other words, before the recorder reads them.
        const walk = document.createTreeWalker(document.body, 4)
        while (walk.nextNode()) {
          const node = walk.currentNode
          if (node.data.includes('zqsecret') && !node.parentElement.closest('[data-replay-mask],[data-replay-block],[contenteditable],textarea')) node.data = word()
        }
      }
    }
    return { begin, burst, chance }
  }

  /** A document as lines, the live one or one drawn, each part said the same way of either. */
  const said_of = (doc, live) => {
    const lines = []
    const css = (rules) => [...rules].map((rule) => rule.cssText.replaceAll('.rp-hover', ':hover').replace(/\s+/g, ' ')).filter((rule) => !rule.startsWith('rp-none'))
    const rules_of = (sheet) => {
      if (sheet === null) return []
      const all = css(sheet.cssRules)
      // The player before v0.11.0 put a copy of each hover rule after it.
      return live ? all : all.filter((rule, at) => !(rule.includes(':hover') && sheet.cssRules[at].cssText.includes('.rp-hover') && at > 0 && all[at - 1] === rule && sheet.cssRules[at - 1].cssText.includes(':hover')))
    }
    const walk = (node, depth, own) => {
      const pad = ' '.repeat(depth)
      if (node.nodeType === 3) {
        const parent = node.parentElement
        if (node.data === '' || (parent?.localName === 'head' && node.data.trim() === '')) return
        lines.push(`${pad}"${own ? node.data.replace(/\S/g, '*') : node.data}"`)
        return
      }
      if (node.nodeType !== 1) return
      const tag = node.localName
      if (['script', 'noscript', 'base'].includes(tag) || node.hasAttribute('data-rp-player')) return
      if (tag === 'meta' && !node.hasAttribute('charset')) return
      if (node.hasAttribute('data-rp-adopted')) return void lines.push(`adopted ${rules_of(node.sheet).join('')}`)
      if (tag === 'iframe' || node.classList.contains('left-out')) {
        const box = node.getBoundingClientRect()
        return void lines.push(`${pad}[left out ${tag} ${tag === 'iframe' ? '' : `${Math.round(box.width) > 0}`}]`)
      }
      const mine = own || node.hasAttribute('data-replay-mask') || node.isContentEditable || (node.getAttribute('contenteditable') ?? 'false') !== 'false'
      const attributes = [...node.attributes]
        .filter(({ name }) => !/^(?:value|checked|selected|open|data-replay-block|srcdoc)$/.test(name))
        .map(({ name, value }) => {
          if (name === 'class') return ['class', value.split(/\s+/).filter((one) => one !== 'rp-hover').join(' ')]
          if (name === 'style') return ['style', node.style.cssText]
          return [name, mine && /^(?:title|data-|aria-|alt)/.test(name) ? value.replace(/\S/g, '*') : value]
        })
        .filter(([name, value]) => !(name === 'class' && value === '') && !(name === 'style' && value === ''))
        .map(([name, value]) => `${name}=${value}`)
        .sort((a, b) => a.localeCompare(b))
      const states = []
      if (tag === 'input' && ['checkbox', 'radio'].includes(node.type)) states.push(node.checked ? 'ticked' : 'unticked')
      else if (tag === 'input' && node.type !== 'button') states.push(`${node.value.length} long`)
      else if (tag === 'input') states.push(mine ? node.value.replace(/\S/g, '*') : node.value)
      else if (tag === 'textarea') states.push(`${node.value.length} long`)
      if (tag === 'dialog') states.push(node.open ? (node.matches(':modal') ? 'modal' : 'open') : 'closed')
      if (node.hasAttribute('popover')) states.push(node.matches(':popover-open') ? 'shown' : 'hidden')
      if (node.scrollTop !== 0 || node.scrollLeft !== 0) states.push(`at ${Math.round(node.scrollLeft)},${Math.round(node.scrollTop)}`)
      lines.push(`${pad}<${tag} ${attributes.join(' ')}> ${states.join(' ')}`)
      if (tag === 'style') return void lines.push(`${pad} ${rules_of(node.sheet).join('')}`)
      if (tag === 'textarea') return
      // Two texts beside each other draw as one.
      let words = ''
      const end = () => {
        if (words !== '') lines.push(`${pad} "${mine ? words.replace(/\S/g, '*') : words}"`)
        words = ''
      }
      for (const child of node.childNodes) {
        if (child.nodeType === 3) words += tag === 'head' && child.data.trim() === '' ? '' : child.data
        else if (child.nodeType === 1) {
          end()
          walk(child, depth + 1, mine)
        }
      }
      end()
    }
    walk(doc.documentElement, 0, false)
    if (live) lines.push(`adopted ${doc.adoptedStyleSheets.flatMap((sheet) => css(sheet.cssRules)).join('')}`)
    return lines
  }

  const rested = (ms) => new Promise((done) => setTimeout(done, ms))
  /** Record a page of this seed: what it was at each moment it stood still, and what each recorder sent. */
  const run = async (seed, names) => {
    const { begin, burst, chance } = made(seed)
    begin(seed % 4 === 0 ? 500 : 5 + chance(30))
    await rested(30)
    for (const name of names) globalThis[name].start()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }))
    const truths = []
    // What the browser itself says of the page's scroll: it says none where it draws no frame.
    const heard = []
    document.addEventListener('scroll', ({ target }) => target === document && heard.push([Date.now(), scrollY]))
    for (let at = 0; at < 6; at += 1) {
      // The first changes land on a big page while its picture is still being sent in slices.
      const bursts = at === 0 ? 6 : 1 + chance(12)
      for (let nth = 0; nth < bursts; nth += 1) {
        burst()
        if (chance(3) !== 0) await rested(chance(3) * 8)
      }
      await rested(750)
      truths.push({ at: Date.now(), said: said_of(document, true) })
      await rested(20)
    }
    // A last change, and what was sent is read once all of it is there: a chunk is gzipped in a worker, which
    // takes its time on a loaded machine. Ten seconds, or it never comes.
    document.documentElement.setAttribute('data-fuzz-last', '')
    await rested(150)
    for (const name of names) globalThis[name].flush()
    const lost = new Set(names)
    for (let tries = 0; tries < 100 && lost.size > 0; tries += 1) {
      await rested(100)
      for (const name of lost) if (await globalThis[name].whole('data-fuzz-last')) lost.delete(name)
    }
    const texts = {}
    const events = {}
    for (const name of names) {
      texts[name] = (await globalThis[name].texts()).join('\n')
      events[name] = await globalThis[name].events()
    }
    return { truths, texts, events, heard, lost: [...lost] }
  }
  /** These events played by this player: what is drawn at each moment asked for, in turn. */
  const played = (name, events, moments) => {
    const root = document.body.appendChild(document.createElement('div'))
    const player = globalThis[name].player(events, root)
    const first = events[0].timestamp
    const drawn = moments.map((at) => {
      player.pause(at - first)
      return said_of(player.iframe.contentDocument, false)
    })
    player.destroy()
    root.remove()
    return drawn
  }
  /** One player gone about, another built for each moment: the same page. And played to its end, the page a jump there draws. */
  const agreed = async (name, events, moments) => {
    const root = document.body.appendChild(document.createElement('div'))
    const player = globalThis[name].player(events, root)
    const about = moments.map((at) => {
      player.pause(at)
      return said_of(player.iframe.contentDocument, false)
    })
    const anew = moments.map((at) => {
      const other = globalThis[name].player(events, root)
      other.pause(at)
      const said = said_of(other.iframe.contentDocument, false)
      other.destroy()
      return said
    })
    player.pause(player.total())
    const end = said_of(player.iframe.contentDocument, false)
    player.pause(0)
    const finished = new Promise((done) => player.on('finish', done))
    player.speed(12)
    player.play()
    await finished
    await rested(50)
    const seen = said_of(player.iframe.contentDocument, false)
    player.destroy()
    root.remove()
    return { about, anew, end, seen }
  }
  globalThis.fuzz = { run, played, agreed }
}

/** In letters of one width: a masked text's stars are as wide as what they stand for, and what scrolls there scrolls as far. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>*{font-family:monospace}.scrolls{width:90px;height:60px;overflow:auto}.k1{color:rgb(3,3,3)}.k1:hover{opacity:.4}@media (min-width:1px){.k2{margin:2px}}</style></head><body><div id="app"></div><div style="height:1500px"></div></body></html>`

/* ── The runs ────────────────────────────────────────────────────────────── */

const names = BASE === null ? ['here'] : ['here', 'base']
const scripts = await Promise.all([bundled(ROOT, 'here'), ...(BASE === null ? [] : [bundled(BASE, 'base')])])
const browser = await chromium.launch()
const ORIGIN = 'https://fuzz.test'
const opened = async (html) => {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } })
  const page = await context.newPage()
  const failures = []
  page.on('pageerror', (error) => failures.push(String(error)))
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }))
  await page.goto(`${ORIGIN}/`)
  for (const content of scripts) await page.addScriptTag({ content })
  await page.evaluate(in_page)
  return { page, failures, close: () => context.close() }
}
/** The first lines two pages differ in. */
const parted = (truth, drawn) => {
  const at = truth.findIndex((line, nth) => line !== drawn[nth])
  if (at === -1 && truth.length === drawn.length) return null
  const from = at === -1 ? truth.length : at
  return { line: from, truth: truth.slice(Math.max(0, from - 1), from + 3), drawn: drawn.slice(Math.max(0, from - 1), from + 3) }
}

const tally = new Map()
const note = (what, seed, problem) => {
  const said = tally.get(what) ?? { right: 0, wrong: [] }
  if (problem === null) said.right += 1
  else said.wrong.push({ seed, ...problem })
  tally.set(what, said)
}
const one = async (seed) => {
  const { page, failures, close } = await opened(PAGE)
  const { truths, texts, events, heard, lost } = await page.evaluate(([seed, names]) => globalThis.fuzz.run(seed, names), [seed, names])
  await close()
  for (const failure of failures) note('a page without an error', seed, { failure })
  const stage = await opened('<!doctype html><body></body>')
  // Forward, back, and about.
  const order = [0, 1, 2, 3, 4, 5, 3, 0, 5, 2, 4, 1]
  for (const recorded of names) {
    note(`${recorded} records: all of it sent`, seed, lost.includes(recorded) ? { lost: true } : null)
    for (const kept of ['zqsecret']) note(`${recorded} records: nothing private sent`, seed, texts[recorded].includes(kept) ? { leaked: texts[recorded].slice(texts[recorded].indexOf(kept) - 200, texts[recorded].indexOf(kept) + 40) } : null)
    for (const player of names) {
      const drawn = await stage.page.evaluate(([name, events, moments]) => globalThis.fuzz.played(name, events, moments), [player, events[recorded], order.map((at) => truths[at].at)])
      for (const [nth, at] of order.entries()) {
        const problem = parted(truths[at].said, drawn[nth])
        note(`${recorded} records, ${player} plays${nth < 6 ? '' : ', gone back and forth'}`, seed, problem === null ? null : { moment: at, ...problem })
      }
    }
  }
  const total = events.here.at(-1).timestamp - events.here[0].timestamp
  // Any moment, and the events' own: what goes wrong at one of them alone is seldom met by chance.
  const own = [...new Set(events.here.map((event) => event.timestamp - events.here[0].timestamp))]
  const random = Array.from({ length: 32 }, (_, at) => {
    const drawn = (seed * 97 + at * 6151) * 48271
    return at % 4 === 0 ? drawn % total : own[drawn % own.length]
  })
  const { about, anew, end, seen } = await stage.page.evaluate(([events, moments]) => globalThis.fuzz.agreed('here', events, moments), [events.here, random])
  for (const [nth, at] of random.entries()) {
    const problem = parted(anew[nth], about[nth])
    note('here plays: any moment the same however it is come to', seed, problem === null ? null : { at, ...problem })
  }
  note('here plays: played to its end, as a jump there', seed, parted(end, seen))
  for (const failure of stage.failures) note('a console without an error', seed, { failure })
  await stage.close()
  const wrong = [...tally].flatMap(([what, said]) => said.wrong.filter((each) => each.seed === seed).map((each) => ({ what, ...each })))
  if (KEEP !== null && wrong.length > 0) writeFileSync(join(KEEP, `${seed}-${process.pid}.json`), JSON.stringify({ wrong, truths, heard, events: events.here }))
}
if (args.includes('--dump')) {
  const { page } = await opened(PAGE)
  const out = await page.evaluate(([seed, names]) => globalThis.fuzz.run(seed, names), [FROM, names])
  console.log(JSON.stringify({ truths: out.truths, events: out.events.here }))
  await browser.close()
  process.exit(0)
}
const seeds = Array.from({ length: SEEDS }, (_, at) => FROM + at)
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let seed = seeds.shift(); seed !== undefined; seed = seeds.shift()) await one(seed)
  }),
)
await browser.close()

let failed = false
for (const [what, { right, wrong }] of [...tally].sort(([a], [b]) => a.localeCompare(b))) {
  console.log(`${wrong.length === 0 ? '✓' : '✗'} ${what}: ${right} right, ${wrong.length} wrong`)
  if (wrong.length === 0 || (BASE !== null && !what.startsWith('here records, here') && !what.startsWith('here records: '))) continue
  failed = true
  for (const problem of wrong.slice(0, SHOW)) console.log(JSON.stringify(problem, null, 1))
}
process.exitCode = failed ? 1 : 0
