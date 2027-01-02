export function thenableOf<A>(value: A | PromiseLike<A>): PromiseLike<A> {
  return {
    // eslint-disable-next-line unicorn/no-thenable -- the scenario needs a hand-made thenable
    then: async (onFulfilled, onRejected) =>
      await Promise.resolve(value).then(onFulfilled, onRejected),
  };
}
