export function thenableOf<A>(value: A | PromiseLike<A>): PromiseLike<A> {
  return {
    // oxlint-disable-next-line unicorn/no-thenable -- the scenario needs a hand-made thenable
    then: async (onFulfilled, onRejected) => Promise.resolve(value).then(onFulfilled, onRejected),
  };
}
