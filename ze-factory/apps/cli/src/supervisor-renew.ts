import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { SPAWN_FAILED } from '@better-effect/zf-host-node';
import type { ChildEnd } from '@better-effect/zf-host-node';
import {
  BAD_COMMIT_VARIABLE,
  CHILD_VARIABLE,
  DEFAULT_START,
  EXIT,
  HANDOVER_VARIABLE,
  RESTART_VARIABLE,
} from '@better-effect/zf-model';
import type { Environment, StartConfig, StateError } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec } from '@better-effect/zf-ports';
import { readSection } from './cli-config-sections.ts';
import { parseFlags } from './flags.ts';
import { LOAD_LIMIT_MS, TEXT_LIMIT } from './start-failure.ts';
import type { FailureEvent } from './start-failure.ts';
import { newHealState } from './supervisor-heal.ts';
import type { HealState } from './supervisor-heal.ts';
import type { NextSupervisor } from './supervisor-entry.ts';
import type { SupervisorPlace } from './supervisor.ts';

export interface Handover extends SupervisorPlace {
  readonly heal: HealState;
}

const OWN_VARIABLES: readonly string[] = Object.freeze([
  BAD_COMMIT_VARIABLE,
  CHILD_VARIABLE,
  HANDOVER_VARIABLE,
  RESTART_VARIABLE,
]);
const NEVER_AGAIN: readonly number[] = Object.freeze([EXIT.ok, EXIT.locked, EXIT.interrupted]);

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function countOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function lastOf(value: unknown): ChildEnd | undefined {
  if (!isRecord(value)) return undefined;
  const livedMs = countOf(value['livedMs']);
  if (livedMs === undefined) return undefined;
  return { code: countOf(value['code']) ?? null, signal: textOf(value['signal']) ?? null, livedMs };
}

function healOf(value: unknown): HealState {
  if (!isRecord(value)) return newHealState();
  return {
    startHead: textOf(value['startHead']),
    lastGood: textOf(value['lastGood']),
    failHead: textOf(value['failHead']),
    fails: countOf(value['fails']) ?? 0,
    badTip: textOf(value['badTip']),
    installed: textOf(value['installed']),
  };
}

export function handoverOf(env: Environment): Handover | undefined {
  const text = env[HANDOVER_VARIABLE];
  return text === undefined ? undefined : handoverIn(text);
}

export function handoverIn(text: string): Handover {
  const parsed = parseJson(text);
  const found = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
  return {
    restart: Math.max(1, countOf(found['restart']) ?? 1),
    last: lastOf(found['last']),
    heal: healOf(found['heal']),
  };
}

export function ownEnv(env: Environment): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (pair): pair is [string, string] =>
        typeof pair[1] === 'string' && !OWN_VARIABLES.includes(pair[0]),
    ),
  );
}

export function startsAgain(end: { readonly exit: number; readonly reason: string }): boolean {
  if (end.exit === EXIT.resume) return end.reason === 'self-update';
  return !NEVER_AGAIN.includes(end.exit);
}

export interface OrphanEnd {
  readonly exit: number;
  readonly reason: string;
  readonly livedMs: number;
  readonly start: StartConfig | undefined;
}

export interface OrphanWatch {
  readonly note: (end: OrphanEnd) => void;
  readonly end: () => ChildEnd | undefined;
}

export function orphanWatch(parentOf: () => number): OrphanWatch {
  const parent = parentOf();
  let last: ChildEnd | undefined;
  return {
    note: (end) => {
      const { renewSupervisor } = end.start ?? DEFAULT_START;
      if (parentOf() === parent || !renewSupervisor || !startsAgain(end)) return;
      last = { code: end.exit, signal: null, livedMs: end.livedMs };
    },
    end: () => last,
  };
}

export function settingsOf(input: {
  readonly args: readonly string[];
  readonly read: (file: string) => Op<string | undefined, StateError>;
}): () => Op<StartConfig> {
  return () =>
    op('supervisor-settings')(async (ctx) => {
      const flags = parseFlags(input.args);
      if (flags.kind !== 'ok' || flags.value.config === undefined) return DEFAULT_START;
      const text = await ctx.use(settle(input.read(flags.value.config)));
      if (text.kind !== 'ok' || text.value === undefined) return DEFAULT_START;
      const parsed = parseJson(text.value);
      if (parsed.kind !== 'ok') return DEFAULT_START;
      const problems: string[] = [];
      const { start = DEFAULT_START } = readSection(parsed.value, 'start', problems);
      return problems.length === 0 ? start : DEFAULT_START;
    });
}

export interface HandoverFile {
  readonly read: () => Op<string | undefined, StateError>;
  readonly write: (text: string) => Op<unknown, StateError>;
}

export interface RenewInput {
  readonly env: Environment;
  readonly entry: readonly string[];
  readonly exec: Exec;
  readonly settings: () => Op<StartConfig>;
  readonly heal: HealState;
  readonly event: FailureEvent;
  readonly file: HandoverFile;
  readonly launched: () => boolean;
}

function loadProblem(input: RenewInput): Op<string | undefined> {
  return op('supervisor-renew-load')(async (ctx) => {
    const [command = '', ...words] = input.entry;
    const args = [...words, '--help'];
    const ran = await ctx.use(ranOf(input.exec({ command, args, timeout: LOAD_LIMIT_MS })));
    if (ran.kind !== 'ran') return ran.text;
    return ran.output.code === 0 ? undefined : ran.output.stderr;
  });
}

function launch(input: RenewInput, first: string, next: NextSupervisor): Op<number | undefined> {
  return op('supervisor-launch')(async (ctx) => {
    let text = first;
    while (!next.personStopped()) {
      const end = await ctx.use(next.start({ ...ownEnv(input.env), [HANDOVER_VARIABLE]: text }));
      if (end.signal === SPAWN_FAILED) return undefined;
      if (end.code !== EXIT.renew) return end.code ?? EXIT.check;
      const read = await ctx.use(settle(input.file.read()));
      text = (read.kind === 'ok' ? read.value : undefined) ?? '';
    }
    return EXIT.interrupted;
  });
}

export function renewer(
  input: RenewInput,
): (place: SupervisorPlace, next: NextSupervisor) => Op<number | undefined> {
  return (place, next) =>
    op('supervisor-renew')(async (ctx) => {
      const { renewSupervisor } = await ctx.use(input.settings());
      if (!renewSupervisor) return undefined;
      const problem = await ctx.use(loadProblem(input));
      if (problem !== undefined) {
        const why = problem.trim().slice(0, TEXT_LIMIT);
        input.event('supervisor-renew-refused', { restart: place.restart, why });
        return undefined;
      }
      const text = JSON.stringify({ ...place, heal: input.heal });
      if (!input.launched()) {
        const code = await ctx.use(launch(input, text, next));
        if (code !== undefined) return code;
        const why = 'the new supervisor cannot be started';
        input.event('supervisor-renew-refused', { restart: place.restart, why });
        return undefined;
      }
      const written = await ctx.use(settle(input.file.write(text)));
      if (written.kind === 'ok') return EXIT.renew;
      const why = 'the handover file cannot be written';
      input.event('supervisor-renew-refused', { restart: place.restart, why });
      return undefined;
    });
}
