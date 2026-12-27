declare module 'effect' {
  export interface Effect<out A, out E = never, out R = never> {
    readonly _A: A;
    readonly _E: E;
    readonly _R: R;
  }
  export namespace Effect {
    interface Effect<out A, out E = never, out R = never> {
      readonly _A: A;
      readonly _E: E;
      readonly _R: R;
      readonly [Symbol.iterator]: () => Iterator<Effect<A, E, R>, A>;
    }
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
  export interface Some<out A> {
    readonly value: A;
  }
  export interface None<out A> {
    readonly _A: (_: never) => A;
  }
  export namespace Option {
    type Option<A> = None<A> | Some<A>;
    function some<A>(value: A): Option<A>;
    function none<A = never>(): Option<A>;
    function isSome<A>(self: Option<A>): self is Some<A>;
    function isNone<A>(self: Option<A>): self is None<A>;
    function match<A, B, C = B>(
      self: Option<A>,
      cases: { readonly onNone: () => B; readonly onSome: (value: A) => C },
    ): B | C;
    function getOrElse<A, B>(self: Option<A>, onNone: () => B): A | B;
    function map<A, B>(self: Option<A>, f: (value: A) => B): Option<B>;
    function fromNullishOr<A>(a: A): Option<NonNullable<A>>;
    function fromUndefinedOr<A>(a: A): Option<Exclude<A, undefined>>;
    function fromNullOr<A>(a: A): Option<Exclude<A, null>>;
    function getOrUndefined<A>(self: Option<A>): A | undefined;
    function getOrNull<A>(self: Option<A>): A | null;
    function all<
      const I extends readonly Option<unknown>[] | Readonly<Record<string, Option<unknown>>>,
    >(input: I): Option<{ -readonly [K in keyof I]: I[K] extends Option<infer A> ? A : never }>;
    function product<A, B>(self: Option<A>, that: Option<B>): Option<[A, B]>;
    function zipWith<A, B, C>(self: Option<A>, that: Option<B>, f: (a: A, b: B) => C): Option<C>;
    function firstSomeOf<A>(collection: Iterable<Option<A>>): Option<A>;
  }
}
