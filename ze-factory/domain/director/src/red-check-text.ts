import type { CheckRow, LogSection } from './red-check-log.ts';

const TAIL_LINES = 60;
const TAIL_CHARS = 6000;
const LINE_CHARS = 400;
const SPECS_MAX = 5;
const FENCE = '~~~~';

export interface RunLog {
  readonly run: number;
  readonly sections: readonly LogSection[] | undefined;
}

export interface RedFacts {
  readonly head: string;
  readonly checks: readonly CheckRow[];
  readonly logs: readonly RunLog[];
  readonly changed: readonly string[];
  readonly rerun: number | undefined;
}

function code(text: string): string {
  return `\`${text.replaceAll('`', "'")}\``;
}

function tailOf(lines: readonly string[]): readonly string[] {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines.toReversed()) {
    const cut = line.slice(0, LINE_CHARS).replaceAll(FENCE, '~ ~');
    used += cut.length + 1;
    if (kept.length >= TAIL_LINES || used > TAIL_CHARS) break;
    kept.push(cut);
  }
  return kept.toReversed();
}

function specLine(spec: string, changed: readonly string[]): string {
  const name = spec.replace(/^.*?((?:packages|tools|ze-factory|apps)\/)/u, '$1');
  const own = changed.some((file) => file.endsWith(name) || name.endsWith(file));
  return `- Named spec: ${code(name)}${own ? '' : ', not in the PR'}`;
}

function sectionText(section: LogSection, changed: readonly string[]): readonly string[] {
  const steps = section.steps.map(code).join(', ');
  const tail = tailOf(section.lines);
  return [
    '',
    `Job ${code(section.job === '' ? 'log' : section.job)}, the last ${String(tail.length)} lines:`,
    '',
    ...(steps === '' ? [] : [`- Failed step: ${steps}`]),
    ...section.specs.slice(0, SPECS_MAX).map((spec) => specLine(spec, changed)),
    ...(steps === '' && section.specs.length === 0 ? [] : ['']),
    `${FENCE}text`,
    ...tail,
    FENCE,
  ];
}

function logText(log: RunLog, changed: readonly string[]): readonly string[] {
  return log.sections === undefined || log.sections.length === 0
    ? [
        '',
        `The log of run ${String(log.run)} could not be read. The order of GREEN reads it again and puts it in \`inputs/failed-logs/${String(log.run)}.log\`.`,
      ]
    : log.sections.flatMap((section) => sectionText(section, changed));
}

export function redChecksBody(facts: RedFacts): string {
  const names = facts.checks.map((check) => check.name).join(', ');
  return [
    `CI RED ${names}`,
    '',
    `- Head: ${facts.head}`,
    ...facts.checks.map((check) => `- ${code(check.name)}: ${check.link}`),
    ...(facts.rerun === undefined
      ? []
      : [
          `- The runner started run ${String(facts.rerun)} again once for a fault outside the PR. It failed again.`,
        ]),
    '',
    'The runner read these checks. No model reviewed the code of this head: the code review starts when the checks are green.',
    ...facts.logs.flatMap((log) => logText(log, facts.changed)),
    '',
  ].join('\n');
}

export function rerunPhrase(run: number): string {
  return `The runner started the failed jobs of run ${String(run)} again`;
}

export function rerunBody(run: number, head: string): string {
  return `${rerunPhrase(run)}: the log names a fault of the CI machine or of the network, and no failed test, type or lint error. Head: ${head}. When the run fails again, the item goes back to GREEN.\n`;
}
