import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  fileIs,
  mergeFile,
  mergeIfPresent,
  readDoc,
  t3Missing,
  t3Set,
  t3Unset,
} from '@better-effect/zf-harness-contract/otel';
import type {
  Doc,
  HarnessTelemetry,
  OtelSetup,
  OtelTarget,
  Prior,
  Provider,
  SetupError,
  T3Want,
  Vars,
} from '@better-effect/zf-harness-contract/otel';

const NAME = 'T3 Code';

function settingsFile(setup: OtelSetup): string {
  return (
    setup.env['T3_SETTINGS'] ?? path.join(setup.paths.home, '.t3', 'userdata', 'settings.json')
  );
}

const SIGNALS: readonly string[] = Object.freeze(['Traces', 'Metrics', 'Logs']);
const OBSERVABILITY: Vars = Object.freeze(
  Object.fromEntries(
    SIGNALS.map((signal) => [
      `otlp${signal}Url`,
      `http://127.0.0.1:4318/v1/${signal.toLowerCase()}`,
    ]),
  ),
);

function providersOf(
  entries: readonly HarnessTelemetry[],
): readonly (readonly [string, Provider])[] {
  return entries
    .flatMap((entry): readonly (readonly [string, Provider])[] =>
      entry.provider === undefined ? [] : [[entry.harness, entry.provider]],
    )
    .toSorted(([first], [second]) => first.localeCompare(second));
}

export function t3Want(entries: readonly HarnessTelemetry[]): T3Want {
  return Object.freeze({
    observability: OBSERVABILITY,
    providers: Object.freeze(Object.fromEntries(providersOf(entries))),
  });
}

export function t3Observed(entries: readonly HarnessTelemetry[]): string {
  const names = providersOf(entries).map(([name]) => name);
  const last = names.at(-1);
  if (last === undefined) return 'observability';
  const head = names.slice(0, -1);
  const listed = head.length === 0 ? last : `${head.join(', ')} and ${last}`;
  return `observability, ${listed} environments`;
}

function detect(setup: OtelSetup): Op<boolean> {
  return op('setup-otel-detect-t3')(async ({ signal }) => {
    await yieldNow();
    return !signal.aborted && fileIs(setup.system.fileState(settingsFile(setup)), 'file');
  });
}

function check(setup: OtelSetup, want: T3Want, observed: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-t3')(async (ctx) => {
    const { report } = setup;
    if (!(await ctx.use(detect(setup)))) {
      report.skip(`${NAME} settings not found`);
      return;
    }
    const missing = t3Missing(await ctx.use(readDoc(setup, settingsFile(setup))), want);
    if (missing.length === 0) report.pass(`${NAME} (${observed})`);
    else report.fail(`${NAME}: missing ${missing.join(', ')}`);
  });
}

function enable(setup: OtelSetup, want: T3Want): Op<void, SetupError> {
  const set = (doc: Doc, prior: Prior): void => {
    t3Set(doc, prior, want);
  };
  return op<{ errors: SetupError }>('setup-otel-enable-t3')(async (ctx) => {
    const { report } = setup;
    if (await ctx.use(detect(setup)))
      await ctx.use(
        mergeFile(setup, settingsFile(setup), set, 'T3 observability and provider environments'),
      );
    else report.skip(`${NAME} settings not found (${settingsFile(setup)})`);
  });
}

function disable(setup: OtelSetup, want: T3Want): Op<void, SetupError> {
  const unset = (doc: Doc, prior: Prior): void => {
    t3Unset(doc, prior, want);
  };
  return mergeIfPresent(
    setup,
    settingsFile(setup),
    unset,
    'removed T3 observability and provider environments',
  );
}

export function t3TargetFor(entries: readonly HarnessTelemetry[]): OtelTarget {
  const want = t3Want(entries);
  const observed = t3Observed(entries);
  return Object.freeze({
    id: 't3',
    displayName: NAME,
    detect,
    check: (setup: OtelSetup) => check(setup, want, observed),
    enable: (setup: OtelSetup) => enable(setup, want),
    disable: (setup: OtelSetup) => disable(setup, want),
  });
}
