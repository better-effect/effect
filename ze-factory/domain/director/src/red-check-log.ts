export interface CheckRow {
  readonly name: string;
  readonly state: string;
  readonly link: string;
}

export interface LogSection {
  readonly job: string;
  readonly steps: readonly string[];
  readonly specs: readonly string[];
  readonly lines: readonly string[];
  readonly outside: boolean;
}

const REVIEW_JOBS: readonly string[] = Object.freeze(['Verdict', 'CI']);
const RUN_ID: Readonly<RegExp> = Object.freeze(/\/runs\/(\d+)/u);
const JOB_LINE: Readonly<RegExp> = Object.freeze(/^== (.+) ==$/u);
const TASK_LINE: Readonly<RegExp> = Object.freeze(/^-- failed task (.+) --$/u);
const TASKS_LINE = 'failed tasks of ';
const RAW_LINE: Readonly<RegExp> = Object.freeze(
  /^([^\t]+)\t([^\t]*)\t\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?(.*)$/u,
);
const SPEC_WORD: Readonly<RegExp> = Object.freeze(/[\w@./-]+\.spec\.tsx?/u);
const UNKNOWN_STEP = 'UNKNOWN STEP';
const OUTSIDE: Readonly<RegExp> = Object.freeze(
  /The (?:hosted )?runner (?:has received a shutdown signal|lost communication)|No space left on device|ENOSPC|Could not resolve host|getaddrinfo (?:EAI_AGAIN|ENOTFOUND)|ERR_PNPM_(?:FETCH_5\d\d|META_FETCH_FAIL)|Failed to download action|Unable to download artifact|Response status code does not indicate success: 5\d\d|The requested URL returned error: 5\d\d/u,
);
const OWN_FAILURE: Readonly<RegExp> = Object.freeze(
  /-- failed task |^\s*Failed tasks:|AssertionError|error TS\d+|problems? \(|[1-9]\d* findings|\.spec\.tsx?.*(?:✗|FAIL)|(?:✗|FAIL).*\.spec\.tsx?/mu,
);

interface Row {
  readonly step: string | undefined;
  readonly text: string;
}

function unique(items: readonly string[]): readonly string[] {
  return [...new Set(items)];
}

function rowOf(line: string): Row {
  const raw = RAW_LINE.exec(line);
  if (raw === null) return { step: TASK_LINE.exec(line)?.[1], text: line };
  const [, , step = '', text = ''] = raw;
  return { step: step === '' || step === UNKNOWN_STEP ? undefined : step, text };
}

function sectionOf(job: string, lines: readonly string[]): LogSection {
  const rows = lines.map(rowOf);
  const texts = rows.map((row) => row.text);
  const all = texts.join('\n');
  return {
    job,
    steps: unique(rows.flatMap((row) => row.step ?? [])),
    specs: unique(texts.flatMap((text) => SPEC_WORD.exec(text)?.[0] ?? [])),
    lines: texts,
    outside: OUTSIDE.test(all) && !OWN_FAILURE.test(all),
  };
}

function jobOfRaw(line: string): string | undefined {
  return RAW_LINE.exec(line)?.[1];
}

export function sectionsOf(log: string): readonly LogSection[] {
  const jobs = new Map<string, string[]>();
  let current = '';
  for (const line of log.split('\n')) {
    const named = JOB_LINE.exec(line)?.[1];
    current = named ?? jobOfRaw(line) ?? current;
    if (named !== undefined || line.trim() === '' || line.startsWith(TASKS_LINE)) continue;
    const kept = jobs.get(current) ?? [];
    kept.push(line);
    jobs.set(current, kept);
  }
  return [...jobs]
    .filter(([job]) => !REVIEW_JOBS.includes(job))
    .map(([job, lines]) => sectionOf(job, lines));
}

export function runIDOfLink(link: string): number | undefined {
  const found = RUN_ID.exec(link)?.[1];
  return found === undefined ? undefined : Number(found);
}
