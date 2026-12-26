export function machines_written(): Promise<ReadonlyArray<{ readonly path: string; readonly text: string }>>
export function machines_stale(): Promise<ReadonlyArray<string>>
