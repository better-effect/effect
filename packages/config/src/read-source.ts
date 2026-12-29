import { ok, op, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { onAborted } from '@better-effect/kernel/internal';
import { ConfigError } from './config-error.ts';
import { readInto } from './snapshot.ts';
import type { Given, Settled } from './snapshot.ts';
import type { ConfigSource, SourceFunction } from './types.ts';

const SOURCE_FAILED = 'the config source failed';

interface Waiting {
  readonly kind: 'waiting';
  readonly call: (take: (value: unknown) => void, refuse: (reason: unknown) => void) => unknown;
}

type Answer = Settled<Given> | Waiting;

interface Named {
  readonly error: object;
  readonly issues: unknown;
}

function isConfigError(named: Named): named is Named & { readonly error: ConfigError } {
  const list = settleSync(() => Array.isArray(named.issues));
  return list.kind === 'ok' && list.value;
}

function unread(value: unknown): Given {
  return { value, readings: new Map() };
}

function errorObjectOf(value: unknown): Settled<object | undefined> {
  const instance = settleSync(() => value instanceof Error);
  if (instance.kind !== 'ok') return instance;
  const isObject = (typeof value === 'object' || typeof value === 'function') && value !== null;
  return ok(instance.value && isObject ? value : undefined);
}

function recognised({ value: given, readings }: Given): Settled<ConfigError | undefined> {
  const error = errorObjectOf(given);
  if (error.kind !== 'ok') return error;
  const value = error.value;
  if (value === undefined) return ok(undefined);
  const name = readInto(readings, value, 'name');
  if (name.kind !== 'ok') return name;
  if (name.value.kind !== 'ok' || name.value.value !== 'ConfigError') return ok(undefined);
  const issues = readInto(readings, value, 'issues');
  if (issues.kind !== 'ok') return issues;
  if (issues.value.kind !== 'ok') return ok(undefined);
  const named = { error: value, issues: issues.value.value };
  return ok(isConfigError(named) ? named.error : undefined);
}

function resolved(value: unknown): Answer {
  const given = unread(value);
  const holder = typeof value === 'function' || typeof value === 'object' ? value : null;
  if (holder === null) return ok(given);
  const read = readInto(given.readings, holder, 'then');
  if (read.kind !== 'ok') return read;
  if (read.value.kind !== 'ok') return read.value;
  const then = read.value.value;
  if (typeof then !== 'function') return ok(given);
  const call: Waiting['call'] = (...settlers): unknown => Reflect.apply(then, holder, settlers);
  return { kind: 'waiting', call };
}

async function awaited(answer: Answer): Promise<Settled<Given>> {
  if (answer.kind !== 'waiting') return answer;
  const next = Promise.withResolvers<Settled<Given>>();
  let open = true;
  const settle = (read: () => Answer): void => {
    if (!open) return;
    open = false;
    next.resolve(awaited(read()));
  };
  await Promise.resolve();
  const called = settleSync(() =>
    answer.call(
      (value) => {
        settle(() => resolved(value));
      },
      (defect) => {
        settle(() => ({ kind: 'defect', defect }));
      },
    ),
  );
  if (called.kind !== 'ok') settle(() => called);
  return next.promise;
}

async function answerOf(source: SourceFunction, signal: AbortSignal): Promise<Settled<Given>> {
  const aborted = Promise.withResolvers<Settled<Given>>();
  const stopListening = onAborted(signal, () => {
    aborted.resolve({ kind: 'defect', defect: signal.reason });
  });
  const called = settleSync((): unknown => source(signal));
  const answer = called.kind === 'ok' ? resolved(called.value) : called;
  const settled = await Promise.race([awaited(answer), aborted.promise]);
  stopListening();
  return settled;
}

export function readSource(source: ConfigSource): Op<Given, ConfigError> {
  return op<{ errors: ConfigError }>('config')(async (ctx) => {
    if (typeof source !== 'function') return unread(source);
    const answer = await answerOf(source, ctx.signal);
    ctx.signal.throwIfAborted();
    const given = answer.kind === 'ok' ? answer.value : unread(answer.defect);
    const known = recognised(given);
    if (known.kind === 'ok') {
      if (known.value !== undefined) return ctx.fail(known.value);
      if (answer.kind === 'ok') return given;
    }
    const cause = answer.kind === 'ok' && known.kind === 'defect' ? known.defect : given.value;
    const issues = [{ message: SOURCE_FAILED, path: [] }];
    return ctx.fail(new ConfigError({ issues, cause }));
  });
}
