/** The types of `effect-lint.mjs`, for its tests. */
export type TPlace = { readonly rule: string; readonly line: number; readonly allowed: boolean }
export declare const RULES: Readonly<Record<string, string>>
export declare const scan: (source: string, lang?: 'ts' | 'js') => Promise<ReadonlyArray<TPlace>>
export declare const untested: (root?: string) => ReadonlyArray<string>
export declare const lintCore: (root?: string) => Promise<Readonly<Record<string, ReadonlyArray<TPlace>>>>
export declare const countsOf: (
  places: Readonly<Record<string, ReadonlyArray<TPlace>>>,
) => Readonly<Record<string, Readonly<Record<string, number>>>>
