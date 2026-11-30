export const g = Effect.gen(function* () {
  const total = sum(yield* Rows, 1);
  return total;
});
