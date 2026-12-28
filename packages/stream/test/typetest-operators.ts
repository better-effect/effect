import { filter, map, tap } from '../src/index.ts';
import type { Operator } from '../src/index.ts';
import { expectType } from '../../kernel/test/support/expect-type.ts';

const isText = (value: string | number): value is string => typeof value === 'string';

expectType<Operator<string | number, string>>()(filter(isText));
expectType<Operator<number, number>>()(filter((value: number) => value > 1));
expectType<Operator<number, boolean>>()(
  map((_value: number, _index, { signal }) => signal.aborted),
);
expectType<Operator<number, number>>()(tap((_value: number, _index, { signal }) => signal.aborted));
// @ts-expect-error -- [STRM-07] the third argument of map is an object that holds the signal
map((_value: number, _index: number, signal: AbortSignal) => signal.aborted);
// @ts-expect-error -- [STRM-07] the third argument of tap is an object that holds the signal
tap((_value: number, _index: number, signal: AbortSignal) => signal.aborted);
