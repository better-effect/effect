export function panic(thrown: unknown): never {
  // oxlint-disable-next-line @better-effect/no-raw-throw -- the one throw statement of the codebase; every other throw calls panic (#2593)
  throw thrown;
}
