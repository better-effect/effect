import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { orElse } from '@better-effect/core';
import { constant } from './check-line.ts';
import type { CheckLine, MachineReport } from './checks.ts';
import {
  Declined,
  DEFAULT_BASE_REF,
  WORK_STATE_NAMES,
  isCodeHarness,
} from '@better-effect/zf-model';
import { vendorLineOf, vendorPairOf } from '@better-effect/zf-job-contract';
import { isLive, jobSlotNameOf, newestLease, twinOf } from '@better-effect/zf-jobs';
import { JOB_NAMES, JOBS } from '@better-effect/zf-registry';
import type { JobLease } from '@better-effect/zf-jobs';
import type {
  Answer,
  AnswerLine,
  DecideQuorumName,
  DirectorState,
  Flags,
  HarnessID,
  Hold,
  JobChoice,
  JobLine,
  SlotRecord,
} from '@better-effect/zf-model';
import type { Prompter } from '@better-effect/zf-ports';
import type { SessionHostProfile } from '@better-effect/zf-session-host-contract';

export const GO_PROMPT = 'Type go to start. Any other answer starts nothing.';
export const GO_AGAIN = 'The answer was empty. Type go to start:';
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

export interface JobSummaryInput {
  readonly choices: readonly JobChoice[];
  readonly saved: readonly JobLine[];
  readonly prefix: string;
  readonly repository: string;
  readonly login: string;
  readonly leases: readonly JobLease[] | undefined;
  readonly agentIDOf: (slot: string) => string;
  readonly now: number;
}

export interface HarnessNotice {
  readonly id: HarnessID;
  readonly text: string;
}
export interface SummaryInput {
  readonly jobs?: JobSummaryInput;
  readonly report: MachineReport;
  readonly answer: Answer;
  readonly slots: readonly string[];
  readonly flags: Flags;
  readonly hold: Hold | null | undefined;
  readonly repository: string;
  readonly host: Pick<SessionHostProfile, 'displayName' | 'testedVersion' | 'texts'>;
  readonly placement: string | undefined;
  readonly notices: readonly HarnessNotice[];
  readonly noDecision?: readonly string[];
  readonly decideQuorum?: {
    readonly name: DecideQuorumName | undefined;
    readonly topModels: readonly string[] | undefined;
  };
}

export function checkLine(line: CheckLine): string {
  const text = `${line.level.padEnd(LEVEL_WIDTH)} ${line.name}: ${line.detail}`;
  return line.fix === undefined ? text : `${text}. Fix: ${line.fix}`;
}

function noticesOf(answer: Answer, notices: readonly HarnessNotice[]): readonly string[] {
  const used = notices.filter((notice) => answer.lines.some((line) => line.harness === notice.id));
  return [...new Set(used.map((notice) => notice.text))];
}

function vendorOf(report: MachineReport, harness: string, model: string): string {
  const offered = report.usable.find((item) => item.harness.id === harness);
  return offered?.offer.kept.find((item) => item.model === model)?.vendor ?? 'unknown';
}

function coreLines(input: SummaryInput): readonly string[] {
  const { report, flags } = input;
  const { displayName, testedVersion } = input.host;
  if (flags.dryRun || report.coreVersion === undefined) {
    return [`${displayName}: not checked (--dry-run)`];
  }
  return [
    `${displayName} ${report.coreVersion}`,
    ...(report.coreVersion === testedVersion
      ? []
      : [`WARN ${displayName} ${report.coreVersion} is not the tested version ${testedVersion}`]),
  ];
}

function telemetryLines(input: SummaryInput): readonly string[] {
  const { telemetryEnabled } = input.report;
  return telemetryEnabled === undefined
    ? []
    : [
        `Telemetry: enabled now (${telemetryEnabled}). The setup script changed the settings of a harness. The sessions start after it and read the new settings.`,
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
    ...(flags.anyReviewer ? ['--any-reviewer'] : []),
    ...(flags.allowUnpriced ? ['--allow-unpriced'] : []),
  ];
  return caps.length === 0 ? [NO_CAP] : caps.map((cap) => `Cap: ${cap}`);
}

function quorumLines({ decideQuorum }: SummaryInput): readonly string[] {
  if (decideQuorum?.name !== 'top-models') return [];
  const { topModels } = decideQuorum;
  return topModels === undefined
    ? [
        'Decide: models.md names no top model, so the quorum is two picks of two vendors, none of them the vendor of the asker',
      ]
    : [
        `Decide: the quorum is two picks of two workers on top models, not the asker: ${topModels.join(', ')}`,
      ];
}

function decideLines(input: SummaryInput): readonly string[] {
  const models = input.noDecision ?? [];
  return [
    ...(models.length === 0 ? [] : [`Decide: these models take no decision: ${models.join(', ')}`]),
    ...quorumLines(input),
  ];
}

function leaseLine(input: JobSummaryInput, choice: JobChoice): string {
  const slot = jobSlotNameOf(input.prefix, choice.job);
  const pair = vendorPairOf(JOBS, choice.job);
  const self = {
    slot,
    job: choice.job,
    agentId: input.agentIDOf(slot),
    model: choice.model,
    vendor: choice.vendor,
    pair,
  };
  const leases = input.leases ?? [];
  const newest = newestLease(leases, choice.job);
  const twin = twinOf(leases, self, input.now);
  if (isLive(newest, input.now) && newest !== undefined) {
    return newest.holder === self.agentId
      ? `Lease ${choice.job}: held by this machine until ${newest.leaseUntil}; it keeps the lease after go.`
      : `Lease ${choice.job}: held by ${newest.holder} until ${newest.leaseUntil}; this machine waits as a standby.`;
  }
  return twin === undefined || pair === undefined
    ? `Lease ${choice.job}: free; this machine takes it after go.`
    : `WARN lease ${choice.job}: ${vendorLineOf(pair)} (${twin.holder} uses ${twin.vendor}).`;
}

export function jobSummaryLines(input: JobSummaryInput): readonly string[] {
  if (input.choices.length === 0) {
    const held = input.saved.flatMap(({ job }) => (JOB_NAMES.includes(job) ? [job] : []));
    return held.length === 0
      ? []
      : [`Jobs: off. A lease of this machine for ${held.join(', ')} is released after go.`];
  }
  return [
    ...input.choices.map(
      (choice) =>
        `Job ${choice.job}  ${choice.harness}  ${choice.model}  ${choice.vendor}  every ${String(choice.everyMinutes)} min  slot ${jobSlotNameOf(input.prefix, choice.job)}`,
    ),
    ...(input.choices.every(({ harness }) => isCodeHarness(harness))
      ? []
      : [
          `WARN a job session keeps gh and git push: its model writes to ${input.repository} as ${input.login} itself.`,
        ]),
    'Job slots do not count in the workers.',
    ...(input.leases === undefined ? [] : input.choices.map((choice) => leaseLine(input, choice))),
  ];
}

function holdWho(by: Hold['by']): string {
  switch (by) {
    case 'sigint':
    case 'stop-flag':
    case 'stop-file':
      return 'A stop by a person';
    case 'sweep-log':
      return 'A team stop on the sweep log';
    case 'cap':
      return 'A cap stop';
    case 'breaker':
      return 'A breaker stop';
    default:
      return by satisfies never;
  }
}

function holdLine(hold: Hold): string {
  const head = `${holdWho(hold.by)} holds since ${hold.at}.`;
  return hold.by === 'sweep-log'
    ? `${head} It holds until the team stop is removed.`
    : `${head} Your go lifts it.`;
}

function stagesText(line: AnswerLine): string {
  return line.states === undefined ? '' : `  stages: ${line.states.join(', ')}`;
}

export function untakenLines(answer: Answer): readonly string[] {
  const untaken = WORK_STATE_NAMES.filter((state) =>
    answer.lines.every((line) => line.states?.includes(state) === false),
  );
  return untaken.length === 0
    ? []
    : [`No worker of this machine takes: ${untaken.join(', ')}. Another machine must take them.`];
}

export function summaryLines(input: SummaryInput): readonly string[] {
  const { answer, flags, hold } = input;
  const total = answer.lines.reduce((sum, line) => sum + line.workers, 0);
  return [
    `Login: ${answer.login}  Machine: ${answer.machine}  Prefix: ${answer.prefix}`,
    ...answer.lines.map(
      (line) =>
        `${line.harness}  ${line.model}  ${vendorOf(input.report, line.harness, line.model)}  x${String(line.workers)}${stagesText(line)}`,
    ),
    ...untakenLines(answer),
    `Slots: ${input.slots.join(', ')}`,
    `Workers: ${String(total)}`,
    ...(input.jobs === undefined ? [] : jobSummaryLines(input.jobs)),
    ...coreLines(input),
    ...telemetryLines(input),
    ...(flags.dryRun ? [] : [input.host.texts.placementLine(input.placement)]),
    ...(hold === null || hold === undefined ? [] : [holdLine(hold)]),
    ...(flags.baseRef === DEFAULT_BASE_REF ? [] : [`Base ref: ${flags.baseRef}`]),
    ...(flags.only === undefined
      ? []
      : [`Only: ${flags.only.map((n) => `#${String(n)}`).join(', ')}`]),
    ...noticesOf(answer, input.notices),
    ...(flags.states === undefined ? [] : [`States: ${flags.states.join(', ')}`]),
    ...decideLines(input),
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
    const first = await ctx.use(orElse(prompter.ask(GO_PROMPT), () => constant('no-input', 'no')));
    const reply =
      first.trim() === ''
        ? await ctx.use(orElse(prompter.ask(GO_AGAIN), () => constant('no-input', '')))
        : first;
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
    ...(state.hold === null ? [] : [`${holdWho(state.hold.by)} holds since ${state.hold.at}.`]),
    ...table,
  ];
}
