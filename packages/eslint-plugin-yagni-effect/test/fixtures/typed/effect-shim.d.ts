// Minimal typings of effect for typed rule fixtures, written for this repository.
declare module 'effect' {
  export interface Effect<out A, out E = never, out R = never> {
    readonly _A: A;
    readonly _E: E;
    readonly _R: R;
  }
  export namespace Effect {
    function gen<A, E, R>(
      body: () => Generator<Effect<unknown, E, R>, A, unknown>,
    ): Effect<A, E, R>;
    function fn<Args extends readonly unknown[], A, E, R>(
      body: (...args: Args) => Generator<Effect<unknown, E, R>, A, unknown>,
    ): (...args: Args) => Effect<A, E, R>;
    function succeed<A>(value: A): Effect<A>;
    function fail<E>(error: E): Effect<never, E>;
    function tryPromise<A, E>(options: {
      try: () => Promise<A>;
      catch: (cause: unknown) => E;
    }): Effect<A, E>;
  }
}
