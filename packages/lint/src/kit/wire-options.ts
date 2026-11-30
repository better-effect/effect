/** Options text every migrated `wire(...)` call carries: Effect's runtime never retries a failed build, so the call says `false`. */
export const WIRE_OPTIONS = '{ retryFailedBuild: false }';

/** Text of a migrated `wire` call over `mapText`. */
export function wireCall(mapText: string): string {
  throw new Error(`not implemented: ${mapText}`);
}
