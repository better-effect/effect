export const g = Effect.gen(function* () {
  const startedAt = yield* Clock.currentTimeMillis;
  return startedAt;
});
