import type { RemoteAsk, RemoteUnit, RemoteUnitRun } from '@better-effect/zf-ports';

const UNIT_MARK = 'runner-test: ';
const WEBSITE_LINE = 'runner-test-website: yes';
const ROOT_MARK = 'runner-test-root: ';
const MARK = 'runner-test-';
const BEGIN: Readonly<RegExp> = Object.freeze(/^runner-test-begin: (\d+) (\S+) (.+)$/u);
const END: Readonly<RegExp> = Object.freeze(/^runner-test-end: (\d+) (\d{1,3}|missing|late)$/u);
const ROOT_FORM: Readonly<RegExp> = Object.freeze(/^\/[^\s/]/u);
const OUTPUT = '|';
const NOTES: Readonly<Record<string, string>> = Object.freeze({
  missing: 'not run: the spec does not exist there',
  late: 'not run: the command did not end in 10 minutes',
});

function unitLine(unit: RemoteUnit, at: number): string {
  const words = unit.kind === 'spec' ? ['spec', unit.path] : ['target', unit.project, unit.target];
  return `${UNIT_MARK}${[String(at), ...words].join(' ')}`;
}

export function requestMessageOf(ask: Pick<RemoteAsk, 'issue' | 'units' | 'website'>): string {
  const lines = ask.units.map((unit, at) => unitLine(unit, at + 1));
  const website = ask.website ? [WEBSITE_LINE] : [];
  return `${[`runner tests of issue ${String(ask.issue)}`, '', ...website, ...lines].join('\n')}\n`;
}

interface Open {
  readonly at: number;
  readonly cwd: string;
  readonly line: string;
  readonly output: string[];
}

function rootIn(lines: readonly string[]): string | undefined {
  const [first, ...more] = lines.filter((line) => line.startsWith(ROOT_MARK));
  const root = first?.slice(ROOT_MARK.length).trim();
  return root !== undefined && more.length === 0 && ROOT_FORM.test(root) ? root : undefined;
}

function ranOf(open: Open, word: string, root: string): RemoteUnitRun {
  const note = NOTES[word];
  const text = open.output.map((line) => `${line}\n`).join('');
  return {
    code: note === undefined ? Number(word) : undefined,
    note,
    cwd: open.cwd,
    line: open.line,
    output: text.replaceAll(`${root}/`, () => ''),
  };
}

interface Reading {
  readonly runs: RemoteUnitRun[];
  open: Open | undefined;
}

function outputLine(reading: Reading, line: string): void {
  reading.open?.output.push(line.slice(line.startsWith(`${OUTPUT} `) ? 2 : 1));
}

function markFits(reading: Reading, line: string, root: string): boolean {
  const { open, runs } = reading;
  if (open === undefined) {
    const [, begun, cwd = '', command = ''] = BEGIN.exec(line) ?? [];
    if (begun !== String(runs.length + 1)) return false;
    reading.open = { at: Number(begun), cwd, line: command, output: [] };
    return true;
  }
  const [, ended, word = ''] = END.exec(line) ?? [];
  if (ended !== String(open.at)) return false;
  runs.push(ranOf(open, word, root));
  reading.open = undefined;
  return true;
}

export function requestRunsOf(log: string, count: number): readonly RemoteUnitRun[] | undefined {
  const lines = log.split('\n');
  const root = rootIn(lines);
  if (root === undefined) return undefined;
  const reading: Reading = { runs: [], open: undefined };
  for (const line of lines) {
    if (line.startsWith(OUTPUT)) outputLine(reading, line);
    else if (line.startsWith(ROOT_MARK) || !line.startsWith(MARK)) continue;
    else if (!markFits(reading, line, root)) return undefined;
  }
  return reading.open === undefined && reading.runs.length === count ? reading.runs : undefined;
}
