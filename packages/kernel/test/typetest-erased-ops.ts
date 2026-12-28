import { NamedError } from '../src/named-error.ts';
import type { AnyOp, Op, RunContext, RunnableOp, Work } from '../src/types.ts';
import {
  expectAssignable,
  expectEqual,
  expectNotAssignable,
  typeOnly,
} from './support/expect-type.ts';
import { callWith } from './support/call.ts';

class Boom extends NamedError('Boom')<{ id: string }> {}
interface Db {
  get: (id: string) => string;
}
type WaitUntil = NonNullable<RunContext['waitUntil']>;
type WithDb = Op<number, Boom, { db: Db }>;
type WithoutDeps = Op<number, Boom>;

declare const runnable: RunnableOp;
declare const held: AnyOp;

typeOnly(() => {
  expectEqual<AnyOp, Op<unknown, unknown, never>>();
  expectEqual<RunnableOp, Op<unknown, unknown, unknown>>();
  expectEqual<Parameters<WaitUntil>[0], Work>();
});

typeOnly(() => {
  expectAssignable<AnyOp, WithDb>();
  expectAssignable<AnyOp, WithoutDeps>();
  expectAssignable<AnyOp, RunnableOp>();
});

typeOnly(() => {
  expectNotAssignable<RunnableOp, AnyOp>();
  expectNotAssignable<RunnableOp, WithDb>();
  expectNotAssignable<RunnableOp, WithoutDeps>();
});

typeOnly(async () => {
  await callWith(runnable, { deps: { anything: true } });
  await runnable({});
});

typeOnly(async () => {
  // @ts-expect-error -- an op held as AnyOp cannot be run: its deps type is never
  await held({});
});
