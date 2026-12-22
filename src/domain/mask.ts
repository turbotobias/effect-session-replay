/**
 * What a DOM recording never shows as text (`../record-dom`): a reader's own
 * details shown back to them, every letter (the product's
 * `ReplayMask.personal`); anywhere else, any email address and any run of
 * nine digits or more, spaced or not (a phone number). What a reader types is
 * masked by the recorder itself, so it never leaves the tab.
 *
 * A masked letter is a star; a player draws it as a bar (`../player-dom`).
 *
 * Plain functions (R1).
 */
import * as Predicate from 'effect/Predicate'

/** An email address, anywhere in a text. */
export const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g

/**
 * The same, tried only where a run of its characters starts (the first group: what stands before it).
 * `EMAIL` alone reads such a run again from each of its characters: 10 ms for 2,200 letters of Thai,
 * which is written without spaces.
 */
const EMAIL_FROM_START = new RegExp(`(^|[\\s@<>()])(${EMAIL.source})`, 'g')

/** A run of digits that may be a phone number: masked when it holds nine digits or more. */
export const PHONE = /\+?\d[\d\s().-]{7,}\d/g

/** How many digits make a run a phone number. */
export const PHONE_DIGITS = 9

/** Every letter of a text a star; its spaces stay, so the page keeps its shape. */
export const stars = (text: string): string => text.replace(/\S+/g, (run) => '*'.repeat(run.length))

/** A text with every email and phone number in it masked. */
export const contacts_masked = (text: string): string => {
  // Asked of every text on a page, and most hold neither: an email has its `@`, a phone number its digits.
  const said = text.includes('@') ? text.replace(EMAIL_FROM_START, (_, before: string, email: string) => `${before}${stars(email)}`) : text
  return said.length < PHONE_DIGITS ? said : said.replace(PHONE, (run) => (run.replace(/\D/g, '').length >= PHONE_DIGITS ? stars(run) : run))
}

/**
 * As much of an element as masking asks of it: whether it stands inside one
 * of the product's — the nearest that matches, or none, as the DOM's
 * `Element.closest` answers. Said here, not as the DOM's `HTMLElement`, so a
 * Worker, whose types have no DOM, reads this file too
 * (`tsconfig.worker.json`); a page's element is one.
 */
export type TMaskedIn = { readonly closest: (selectors: string) => object | null }

/**
 * How the recorder masks a text, for the product's `personal` elements: inside
 * one, every letter; elsewhere, emails and phone numbers.
 */
export const masked_text =
  (personal: string) =>
  (text: string, element: TMaskedIn | null): string =>
    Predicate.isNotNullish(element?.closest(personal)) ? stars(text) : contacts_masked(text)
