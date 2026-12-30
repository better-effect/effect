declare module 'side-effects' {
  export interface Some<out A> {
    readonly value: A;
  }
  export interface None<out A> {
    readonly _A: (_: never) => A;
  }
  export type Maybe<A> = None<A> | Some<A>;
}
