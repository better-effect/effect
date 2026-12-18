import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { orElse } from '@better-effect/core';
import { constant } from './check-line.ts';
import type { CheckLine, MachineReport } from './checks.ts';
import { Declined } from './errors.ts';
import { DEFAULT_BASE_REF } from './model.ts';
import type { Answer, DirectorState, Flags, Hold, SlotRecord } from './model.ts';
import type { Prompter } from './ports.ts';

export const GO_PROMPT = 'Type go to start. Any other answer starts nothing.';
export const NOTHING_STARTED = 'Nothing started.';
export const NO_CAP = 'no cap: the run goes on until a person stops it';
export const LEVEL_WIDTH = 4;
export const NO_STATE_FILE = 'contribute: no state file. No agent-director ran on this machine.';
export const STATUS_HEADER: readonly string[] = Object.freeze([
  'slot',
  'harness',
  'model',
  'phase',
  'issue',
  'session',
]);

export interface SummaryInput {
  readonly report: MachineReport;
  readonly answer: Answer;
  readonly slots: readonly string[];
  readonly flags: Flags;
  readonly hold: Hold | null | undefined;
  readonly repository: string;
  readonly tested: string;
}

export function checkLine(line: CheckLine): string {
  const text = `${line.level.padEnd(LEVEL_WIDTH)} ${line.name}: ${line.detail}`;
  return line.fix === undefined ? text : `${text}. Fix: ${line.fix}`;
}

function vendorOf(report: MachineReport, harness: string, model: string): string {
  const offered = report.usable.find((item) => item.harness.kind === harness);
  return offered?.offer.kept.find((item) => item.model === model)?.vendor ?? 'unknown';
}

function herdrLines(input: SummaryInput): readonly string[] {
  const { report, flags, tested } = input;
  if (flags.dryRun || report.herdrVersion === undefined) {
    return ['Herdr: not checked (--dry-run)'];
  }
  return [
    `Herdr ${report.herdrVersion}`,
    ...(report.herdrVersion === tested
      ? []
      : [`WARN Herdr ${report.herdrVersion} is not the tested version ${tested}`]),
    ...report.integrationsToInstall.map((kind) => `Herdr integration ${kind}: will install`),
  ];
}

function capLines(flags: Flags): readonly string[] {
  const caps = [
    ...(flags.maxItems === undefined ? [] : [`--max-items ${String(flags.maxItems)}`]),
    ...(flags.maxItemsPerSlot === undefined
      ? []
      : [`--max-items-per-slot ${String(flags.maxItemsPerSlot)}`]),
    ...(flags.maxMinutes === undefined ? [] : [`--max-minutes ${String(flags.maxMinutes)}`]),
    ...(flags.maxPrs === undefined ? [] : [`--max-prs ${String(flags.maxPrs)}`]),
    ...(flags.once ? ['--once'] : []),
  ];
  return caps.length === 0 ? [NO_CAP] : caps.map((cap) => `Cap: ${cap}`);
}

export function summaryLines(input: SummaryInput): readonly string[] {
  const { answer, flags, hold } = input;
  const total = answer.lines.reduce((sum, line) => sum + line.workers, 0);
  return [
    `Login: ${answer.login}  Machine: ${answer.machine}  Prefix: ${answer.prefix}`,
    ...answer.lines.map(
      (line) =>
        `${line.harness}  ${line.model}  ${vendorOf(input.report, line.harness, line.model)}  x${String(line.workers)}`,
    ),
    `Slots: ${input.slots.join(', ')}`,
    `Workers: ${String(total)}`,
    ...herdrLines(input),
    ...(hold === null || hold === undefined
      ? []
      : [`A stop by a person holds since ${hold.at}. Your go lifts it.`]),
    ...(flags.baseRef === DEFAULT_BASE_REF ? [] : [`Base ref: ${flags.baseRef}`]),
    ...(flags.only === undefined
      ? []
      : [`Only: ${flags.only.map((n) => `#${String(n)}`).join(', ')}`]),
    ...capLines(flags),
    `This run writes to ${input.repository} as ${answer.login}.`,
    ...(flags.dryRun ? ['Dry run: nothing is written to the tracker and no session starts.'] : []),
  ];
}

export function isGo(text: string): boolean {
  return text.trim().toLowerCase() === 'go';
}

export function confirm(prompter: Prompter): Op<void, Declined> {
  return op<{ errors: Declined }>('confirm')(async (ctx) => {
    const reply = await ctx.use(orElse(prompter.ask(GO_PROMPT), () => constant('no-input', '')));
    if (isGo(reply)) return undefined;
    prompter.say(NOTHING_STARTED);
    return ctx.fail(new Declined({ message: 'not confirmed' }));
  });
}

function rowOf(slot: SlotRecord): readonly string[] {
  return [
    slot.slot,
    slot.harness,
    slot.model,
    slot.phase,
    slot.run === null ? '-' : `#${String(slot.run.issue)}`,
    slot.session.state,
  ];
}

export function statusLines(state: DirectorState | undefined): readonly string[] {
  if (state === undefined) return [NO_STATE_FILE];
  const rows = [STATUS_HEADER, ...state.slots.map(rowOf)];
  const widths = STATUS_HEADER.map((_name, at) =>
    Math.max(...rows.map((row) => row[at]?.length ?? 0)),
  );
  const table = rows.map((row) =>
    row
      .map((cell, at) => cell.padEnd(widths[at] ?? 0))
      .join('  ')
      .trimEnd(),
  );
  return [
    ...(state.hold === null ? [] : [`A stop by a person holds since ${state.hold.at}.`]),
    ...table,
  ];
}
