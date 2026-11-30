/** Options text every migrated `wire(...)` call carries: Effect's runtime never retries a failed build, so the call says `false`. */
export const WIRE_OPTIONS = '{ retryFailedBuild: false }';

/** Text of a migrated `wire` call over `mapText`; `name` is the spelling of `wire` in the file (see `emittedName`). */
export function wireCall(mapText: string, name = 'wire'): string {
  return `${name}(${mapText}, ${WIRE_OPTIONS})`;
}
