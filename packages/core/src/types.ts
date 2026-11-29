// Type-only surface of the core package. RED placeholders: names and type-parameter lists are final,
// bodies are not written yet (aliases are `never`, interfaces are empty). GREEN fills in the real shapes.

/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars */

export interface Clock {}
export interface RunContext {}
export interface Op<_A, _E = never, _R = {}> {}
export type AnyOp = never;
export type ValueOf<_O> = never;
export type ErrorOf<_O> = never;
export type Deps<_O> = never;
export interface OpSpec {}
export type SpecErrors<_S> = never;
export type SpecDeps<_S> = never;
export interface SleepOptions {}
export interface OpContext<_E, _R> {}
export type RunArgs<_R> = never;
export type Outcome<_A, _E> = never;
export interface TaggedError<_Tag extends string> {}
export interface TaggedConstructor<_Tag extends string> {}
export type ReturnedValue<_X> = never;
export type ReturnedError<_X> = never;
export type ReturnedDeps<_X> = never;
export type TagOf<_E> = never;
export type Handlers<_E> = never;
export type UnknownTags<_E, _H> = never;
export type HandlerReturn<_H> = never;
export type Recovered<_O, _H> = never;
export interface SpawnOptions {}
export interface Task<_A, _E> {}
export interface Scope<_E, _R> {}
export type OpCollection = never;
export type MemberOf<_T> = never;
export type Intersect<_U> = never;
export type DepsOfAll<_T> = never;
export type ValuesOf<_T> = never;
export type ResultsOf<_T> = never;
export interface AllOptions {}
export interface TimeoutOptions<_X> {}
export interface Resource<_T> {}
export interface ResourceOptions {}
