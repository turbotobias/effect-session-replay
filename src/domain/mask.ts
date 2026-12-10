/**
 * What a DOM recording never shows as text (`../record-dom`), lifted from
 * Keawloon's recorder (2026-11-28: "mask every input … names, phone numbers"):
 * a reader's own details shown back to them, every letter (the product's
 * `ReplayMask.personal`); anywhere else, any email address and any run of
 * nine digits or more, spaced or not (a phone number). Every field is masked
 * by rrweb itself (`maskAllInputs`), so what a reader types never leaves the
 * tab.
 *
 * A masked letter is a star, as rrweb writes one; a player draws it as a bar
 * (`../player-dom`).
 *
 * Plain functions (R1): no rrweb, no Effect, so a product's test reads them.
 */

/** An email address, anywhere in a text. */
export const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g

/** A run of digits that may be a phone number: masked when it holds nine digits or more. */
export const PHONE = /\+?\d[\d\s().-]{7,}\d/g

/** How many digits make a run a phone number. */
export const PHONE_DIGITS = 9

/** Every letter of a text a star; its spaces stay, so the page keeps its shape. */
export const stars = (text: string): string => text.replace(/\S/g, '*')

/** A text with every email and phone number in it masked. */
export const contacts_masked = (text: string): string =>
  text
    .replace(EMAIL, stars)
    .replace(PHONE, (run) => (run.replace(/\D/g, '').length >= PHONE_DIGITS ? stars(run) : run))

/**
 * As much of an element as masking asks of it: whether it stands inside one
 * of the product's — the nearest that matches, or none, as the DOM's
 * `Element.closest` answers. Said here, not as the DOM's `HTMLElement`, so a
 * Worker, whose types have no DOM, reads this file too
 * (`tsconfig.worker.json`); a page's element is one.
 */
export type TMaskedIn = { readonly closest: (selectors: string) => object | null }

/**
 * rrweb's `maskTextFn` for the product's `personal` elements: inside one,
 * every letter; elsewhere, emails and phone numbers.
 */
export const masked_text =
  (personal: string) =>
  (text: string, element: TMaskedIn | null): string =>
    element?.closest(personal) ? stars(text) : contacts_masked(text)
