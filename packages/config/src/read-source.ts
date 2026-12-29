import { err, ok, op, settleSync } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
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

function unread(value: unknown): Given {
  return { value, readings: new Map() };
}

function recognised({ value, readings }: Given): Result<ConfigError, unknown> {
  const isConfigError = (candidate: unknown): candidate is ConfigError => {
    if (!(candidate instanceof Error)) return false;
    const name = readInto(readings, candidate, 'name');
    if (name.kind !== 'ok' || name.value !== 'ConfigError') return false;
    const issues = readInto(readings, candidate, 'issues');
    return issues.kind === 'ok' && Array.isArray(issues.value);
  };
  const read = settleSync(() => (isConfigError(value) ? ok(value) : err(value)));
  return read.kind === 'ok' ? read.value : err(value);
}

function resolved(value: unknown): Answer {
  const given = unread(value);
  const holder = typeof value === 'function' || typeof value === 'object' ? value : null;
  if (holder === null) return ok(given);
  const read = readInto(given.readings, holder, 'then');
  if (read.kind !== 'ok') return read;
  const then = read.value;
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
    if (known.kind === 'ok') return ctx.fail(known.value);
    if (answer.kind === 'ok') return given;
    const issues = [{ message: SOURCE_FAILED, path: [] }];
    return ctx.fail(new ConfigError({ issues, cause: given.value }));
  });
}
