import { createHash } from 'node:crypto';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { ExecInput, HeavyJobOwner } from '@better-effect/zf-ports';

export const JOB_SUFFIX = '.job.json';
export const EXIT_SUFFIX = '.exit.json';
const JOB_VERSION = 1;
const FIRST_USER_PID = 2;
const ID_PATTERN: Readonly<RegExp> = Object.freeze(/^[a-z0-9-]{1,80}$/u);
const KINDS = Object.freeze(['gate', 'prepare'] as const);

export interface DetachedJob extends HeavyJobOwner {
  readonly id: string;
  readonly command: readonly string[];
  readonly cwd: string;
  readonly head: string;
  readonly digest: string;
  readonly pid: number;
  readonly start: string;
  readonly startedAt: number;
  readonly limitMs: number;
  readonly home: string;
  readonly epoch: string;
  readonly gate?: string;
  readonly stopping?: boolean;
}

export interface JobExit {
  readonly code: number;
  readonly signal: number | null;
  readonly endedAt: number;
  readonly missing: boolean;
}

export interface JobFiles {
  readonly job: string;
  readonly exit: string;
  readonly log: string;
  readonly errors: string;
}

export function jobFilesOf(folder: string, id: string): JobFiles {
  const at = (suffix: string): string => path.join(folder, `${id}${suffix}`);
  return {
    job: at(JOB_SUFFIX),
    exit: at(EXIT_SUFFIX),
    log: at('.log'),
    errors: at('.err.log'),
  };
}

export function spaced(text: string): string {
  return text.trim().replaceAll(/\s+/gu, ' ');
}

export function digestOf(input: ExecInput): string {
  const env = Object.entries(input.ownEnv ?? input.env ?? {})
    .map(([name, value]) => [name, value ?? null] as const)
    .toSorted(([left], [right]) => (left < right ? -1 : 1));
  const { command, args, cwd = '', gate = '' } = input;
  const logged = input.logFile !== undefined;
  return createHash('sha256')
    .update(JSON.stringify([command, args, cwd, gate, logged, env]))
    .digest('hex');
}

function parsed(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined) return undefined;
  const read = settleSync((): unknown => JSON.parse(text));
  return read.kind === 'ok' && isRecord(read.value) ? read.value : undefined;
}

function wholeOf(value: unknown, least: number): number | undefined {
  return isNumber(value) && Number.isSafeInteger(value) && value >= least ? value : undefined;
}

const TEXT_FIELDS = Object.freeze([
  'slot',
  'runId',
  'runDir',
  'cwd',
  'head',
  'digest',
  'start',
  'home',
  'epoch',
] as const);
const WHOLE_FIELDS = Object.freeze(['pid', 'startedAt', 'limitMs'] as const);

type RawJob = Record<string, unknown> &
  Readonly<Record<(typeof TEXT_FIELDS)[number], string>> &
  Readonly<Record<(typeof WHOLE_FIELDS)[number], number>>;

function filled(value: unknown): value is string {
  return isString(value) && value !== '';
}

function isRawJob(raw: Record<string, unknown>): raw is RawJob {
  return (
    TEXT_FIELDS.every((name) => filled(raw[name])) &&
    WHOLE_FIELDS.every((name) => wholeOf(raw[name], 0) !== undefined)
  );
}

function commandOf(raw: Record<string, unknown>): readonly string[] | undefined {
  const command = raw['command'];
  return isArray(command) && command.every(isString) ? command : undefined;
}

export function jobText(job: DetachedJob): string {
  return `${JSON.stringify({ version: JOB_VERSION, ...job })}\n`;
}

function isNamed(raw: Record<string, unknown>, id: string): boolean {
  return raw['version'] === JOB_VERSION && raw['id'] === id && ID_PATTERN.test(id);
}

export function jobOf(text: string | undefined, id: string): DetachedJob | undefined {
  const raw = parsed(text);
  if (raw === undefined || !isNamed(raw, id)) return undefined;
  const kind = KINDS.find((known) => known === raw['kind']);
  const command = commandOf(raw);
  if (kind === undefined || command === undefined || !isRawJob(raw)) return undefined;
  if (raw.pid < FIRST_USER_PID) return undefined;
  const { slot, runDir, cwd, head, digest, pid, start, startedAt, limitMs, home, epoch } = raw;
  const gate = raw['gate'];
  return {
    id,
    kind,
    command,
    slot,
    runId: raw.runId,
    runDir,
    cwd,
    head,
    digest,
    pid,
    start,
    startedAt,
    limitMs,
    home,
    epoch,
    ...(filled(gate) ? { gate } : {}),
    ...(raw['stopping'] === true ? { stopping: true } : {}),
  };
}

export function exitOf(text: string | undefined): JobExit | undefined {
  const raw = parsed(text);
  if (raw === undefined) return undefined;
  const code = wholeOf(raw['code'], 0);
  const endedAt = wholeOf(raw['endedAt'], 0);
  const signal = raw['signal'] === null ? null : wholeOf(raw['signal'], 1);
  if (code === undefined || endedAt === undefined || signal === undefined) return undefined;
  return { code, signal, endedAt, missing: raw['missing'] === true };
}

const WRAPPER_LINES: readonly string[] = Object.freeze([
  'job=$1; end=$2; shift 2',
  'trap : TERM INT HUP',
  'tries=0',
  'until [ -f "$job" ]; do tries=$((tries+1)); [ "$tries" -gt 600 ] && exit 125; sleep 0.05; done',
  'missing=false',
  'if command -v "$1" >/dev/null 2>&1; then "$@"; code=$?; else code=127; missing=true; fi',
  'signal=null',
  '[ "$code" -gt 128 ] && signal=$((code-128))',
  'printf \'{"code":%s,"signal":%s,"endedAt":%s000,"missing":%s}\\n\' "$code" "$signal" "$(date +%s)" "$missing" >"$end.tmp" && mv -f "$end.tmp" "$end"',
]);

export function jobWrapper(): string {
  return WRAPPER_LINES.join('\n');
}
