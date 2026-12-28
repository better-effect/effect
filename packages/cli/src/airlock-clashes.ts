import { NamedError, panic, settleSync } from '@better-effect/core';
import { errorMessage, isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { ExitCode } from './exit-codes.ts';
import type { AirlockClash, MigrationReport } from './report-model.ts';

export interface AirlockPlacement {
  readonly written: readonly string[];
  readonly clashes: readonly AirlockClash[];
  readonly notes: readonly string[];
}

export type Snapshot<Value> =
  | { readonly kind: 'read'; readonly value: Value }
  | { readonly kind: 'unreadable'; readonly message: string };

class UnreadableValueError extends NamedError('UnreadableValueError')<{
  readonly message: string;
}> {}

const NO_MESSAGE = 'the read failed with a cause that has no readable message';

function wrongType(wanted: string): never {
  return panic(new UnreadableValueError({ message: `expected ${wanted}` }));
}

export function snapshotOf<Value>(read: () => Value): Snapshot<Value> {
  const settled = settleSync(read);
  if (settled.kind === 'ok') return { kind: 'read', value: settled.value };
  const text = settleSync(() => errorMessage(settled.defect));
  return { kind: 'unreadable', message: text.kind === 'ok' ? text.value : NO_MESSAGE };
}

function copyList<Item>(value: unknown, copyItem: (item: unknown) => Item): readonly Item[] {
  if (!isArray(value)) return wrongType('a list');
  return Array.from({ length: value.length }, (_, index) => copyItem(value[index]));
}

const copyString = (value: unknown): string => (isString(value) ? value : wrongType('a string'));

export const copyStrings = (value: unknown): readonly string[] => copyList(value, copyString);

function copyClash(value: unknown): AirlockClash {
  if (!isRecord(value)) return wrongType('a clash');
  const { path, inlineFiles } = value;
  return { path: copyString(path), inlineFiles: copyStrings(inlineFiles) };
}

const copyClashes = (value: unknown): readonly AirlockClash[] => copyList(value, copyClash);

function copyPlacement(value: unknown): AirlockPlacement {
  if (!isRecord(value)) return wrongType('a placement');
  const { written, clashes, notes } = value;
  return {
    written: copyStrings(written),
    clashes: copyClashes(clashes),
    notes: copyStrings(notes),
  };
}

export const snapshotClashes = (value: unknown): Snapshot<readonly AirlockClash[]> =>
  snapshotOf(() => copyClashes(value));

export const snapshotPlacement = (value: unknown): Snapshot<AirlockPlacement> =>
  snapshotOf(() => copyPlacement(value));

export interface ClashFields {
  readonly fields: { readonly airlockClashes?: readonly AirlockClash[] };
  readonly problems: readonly string[];
}

export function clashFieldsOf(readValue: () => unknown): ClashFields {
  const field = snapshotOf(readValue);
  if (field.kind === 'unreadable') {
    return { fields: {}, problems: [`airlock clashes cannot be read: ${field.message}`] };
  }
  if (field.value === undefined) return { fields: {}, problems: [] };
  const read = snapshotClashes(field.value);
  if (read.kind === 'unreadable') {
    return { fields: {}, problems: [`airlock clashes cannot be read: ${read.message}`] };
  }
  return { fields: read.value.length === 0 ? {} : { airlockClashes: read.value }, problems: [] };
}

export function withPlainClashes(report: MigrationReport): MigrationReport {
  const rest: Omit<MigrationReport, 'airlockClashes'> = {
    schemaVersion: report.schemaVersion,
    tool: report.tool,
    startedAt: report.startedAt,
    finishedAt: report.finishedAt,
    mode: report.mode,
    configHash: report.configHash,
    project: report.project,
    summary: report.summary,
    dependencies: report.dependencies,
    generated: report.generated,
    files: report.files,
    check: report.check,
    ...(report.harness === undefined ? {} : { harness: report.harness }),
    ...(report.polish === undefined ? {} : { polish: report.polish }),
    ...(report.repairNote === undefined ? {} : { repairNote: report.repairNote }),
    ...(report.spansNote === undefined ? {} : { spansNote: report.spansNote }),
    ...(report.testsRewritten === undefined ? {} : { testsRewritten: report.testsRewritten }),
    idempotentMarks: report.idempotentMarks,
    problems: report.problems,
    exitCode: report.exitCode,
  };
  const { fields, problems } = clashFieldsOf(() => report.airlockClashes);
  return problems.length === 0
    ? { ...rest, ...fields }
    : { ...rest, problems: [...rest.problems, ...problems], exitCode: ExitCode.INTERNAL };
}

const clashLine = ({ path, inlineFiles }: AirlockClash): string =>
  `- ${path} already exists and has no usable \`noRetryAirlock\`. Inline airlocks stay in ${inlineFiles.join(', ')}. Fix: move these airlocks into an airlock folder by hand. Or rename that file, restore the listed files from git and run the upgrade again.`;

export function clashLines(report: MigrationReport): readonly string[] {
  const clashes = clashFieldsOf(() => report.airlockClashes).fields.airlockClashes ?? [];
  return clashes.length === 0 ? [] : ['## Airlock clashes', ...clashes.map(clashLine), ''];
}
