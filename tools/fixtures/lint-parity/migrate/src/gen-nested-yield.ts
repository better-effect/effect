// oxfmt-ignore
export const h = Effect.gen(function* () {
  const out = yield* sink({ ms: (yield* Clock.currentTimeMillis) - 5 });
  return out;
});
