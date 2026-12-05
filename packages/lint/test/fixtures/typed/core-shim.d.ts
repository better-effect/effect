// Minimal typings of @better-effect/core for typed rule fixtures.
declare module '@better-effect/core' {
  export interface OpContext<D = unknown> {
    readonly signal: AbortSignal;
    readonly deps: D;
    use<A>(op: Op<A, unknown, D>): Promise<A>;
    fail(error: unknown): never;
  }
  export interface Op<A, E = never, D = unknown> {
    readonly run: (context: OpContext<D>) => Promise<A>;
    readonly __error?: E;
  }
  export type ValueOf<T> = T extends {
    readonly run: (context: never) => Promise<infer A>;
  }
    ? A
    : never;
  export type ErrorOf<T> = T extends { readonly __error?: infer E } ? E : never;
  export type Deps<T> = T extends {
    readonly run: (context: OpContext<infer D>) => unknown;
  }
    ? D
    : never;
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- mirrors the printed `{}` dependency default
  export function op(): <A>(body: (context: OpContext<{}>) => Promise<A>) => Op<A, never, {}>;
  export function op<A, E = never, D = unknown>(
    body: (context: OpContext<D>) => Promise<A>,
  ): Op<A, E, D>;
  export function use<A, D>(op: Op<A, unknown, D>): Promise<A>;
  export function fromPromise<A>(promise: () => Promise<A>): Op<A, unknown>;
  export function run<A, D>(op: Op<A, unknown, D>, deps?: D): Promise<unknown>;
  export function runOrThrow<A, D>(op: Op<A, unknown, D>, deps?: D): Promise<A>;
  // Added for the backlog typed rules (T-900): tagged failures, outcomes, scopes.
  export type Tag<E> = E extends { readonly _tag: infer T extends string } ? T : never;
  export interface NamedError<Label extends string> extends Error {
    readonly _tag: Label;
    readonly name: Label;
  }
  export interface NamedErrorConstructor<Label extends string> {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- mirrors the printed `{}` fields default
    new <Fields extends object = {}>(
      // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- mirrors the printed `{}` check
      ...args: {} extends Fields ? [fields?: Fields] : [fields: Fields]
    ): NamedError<Label> & Readonly<Fields>;
  }
  export function NamedError<Label extends string>(tag: Label): NamedErrorConstructor<Label>;
  export function fail<E>(error: E): Op<never, E>;
  export type Outcome<A, E = never> =
    | { readonly kind: 'ok'; readonly value: A }
    | { readonly kind: 'fail'; readonly error: E }
    | { readonly kind: 'abort'; readonly reason: unknown };
  export function settle<A, E, D>(op: Op<A, E, D>, deps?: D): Promise<Outcome<A, E>>;
  export interface Scope {
    readonly signal: AbortSignal;
    spawn<A, E>(op: Op<A, E>): Promise<A>;
  }
  export function scope<A, E = never>(body: (scope: Scope) => Promise<A>): Op<A, E>;
  // Added for no-orphan-promise (T-928): an airlock wraps a promise-land callback into an op.
  export function airlock<E>(options: {
    readonly classify: (error: unknown) => E;
  }): <A>(call: (signal: AbortSignal) => Promise<A>) => Op<A, E>;
}
