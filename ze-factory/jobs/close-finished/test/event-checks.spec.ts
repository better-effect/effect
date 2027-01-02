import { describe, expect, it } from '@rstest/core';
import { eventCheckOf, judgeEvent } from '../src/event-checks.ts';
import type { EventCheck, EventFacts } from '../src/event-checks.ts';
import { EVENT_TITLES } from './fixtures/event-issues.ts';

const HEAD = `8225d1c18${'0'.repeat(31)}`;
const check = (title: string, body = '') => eventCheckOf({ title, body });
const lined = (...lines: readonly string[]) => check('event: something', lines.join('\n'));
const finished: EventCheck = { kind: 'ci-finished', pr: 5161 };
const passed: EventCheck = { kind: 'ci-job-passed', pr: 4038, head: '8225d1c', job: 'Verdict' };
const holds: EventCheck = { kind: 'main-holds', file: 'docs/a.md', line: '### Table' };
const TITLE = 'event: the workflow CI finishes on the current head of PR #5161';

const run = (name: string, status: string, runId: number | null = 1) => ({
  name,
  status,
  runId,
  link: `https://checks/${String(runId)}`,
});
const pull = (...checks: ReturnType<typeof run>[]): EventFacts => ({
  kind: 'pull',
  headSha: HEAD,
  checks,
});
const main = (text: string | undefined): EventFacts => ({ kind: 'main', commit: HEAD, text });
const happens = (named: EventCheck, facts: EventFacts) => judgeEvent(named, facts) !== undefined;

describe('event checks: unit tests generated from this BDD description: Given the title and the body of an event issue and the facts of its event, When the check is named and judged, Then only an exact form names a check and only its event happens', () => {
  it('[CFV-01] each of the 21 real titles gives the check of the table, or none (valid, invalid)', () => {
    expect(EVENT_TITLES).toHaveLength(21);
    const kinds = EVENT_TITLES.map(([number, title]) => {
      const found = check(title);
      return [number, typeof found === 'string' ? found : found.kind];
    });
    const expected = EVENT_TITLES.map(([number]) => {
      if (number === 4088) return [number, 'ci-job-passed'];
      return [
        number,
        [3525, 3526, 4803, 4845, 5116, 5142, 5156].includes(number) ? 'none' : 'ci-finished',
      ];
    });
    expect(kinds).toStrictEqual(expected);
  });

  it('[CFV-02] each of the three lines gives its check, with Windows line ends too (valid)', () => {
    expect(lined('text\r', 'Event-check: ci-finished pr=5161\r')).toStrictEqual(finished);
    expect(lined('Event-check: ci-job-passed pr=4038 head=8225d1c job=Verdict')).toStrictEqual(
      passed,
    );
    expect(lined('Event-check: main-holds file=docs/a.md line=### Table\r')).toStrictEqual(holds);
  });

  it('[CFV-03] a title with other letters, a point at the end, "PR 5161" or "PR #0" gives none (invalid)', () => {
    const titles = [
      TITLE.replace('workflow', 'Workflow'),
      `${TITLE}.`,
      TITLE.replace('#', ''),
      TITLE.replace('5161', '0'),
      TITLE.replace(' the ', '  the '),
    ];
    expect(titles.map((title) => check(title))).toStrictEqual(titles.map(() => 'none'));
  });

  it('[CFV-04] a line in a code block is unclear, and one in a quote or inside a sentence gives none (invalid)', () => {
    const line = 'Event-check: ci-finished pr=5161';
    expect(lined('```', line, '```')).toBe('unclear');
    expect(lined(`> ${line}`)).toBe('none');
    expect(lined(`Write ${line} here.`)).toBe('none');
  });

  it('[CFV-05] two lines, an unknown kind, a missing field and an empty job are unclear (invalid)', () => {
    const line = 'Event-check: ci-finished pr=5161';
    expect(lined(line, line)).toBe('unclear');
    expect(lined('Event-check: ci-started pr=1')).toBe('unclear');
    expect(lined('Event-check: main-holds file=docs/a.md')).toBe('unclear');
    expect(lined('Event-check: ci-job-passed pr=1 head=8225d1c job=')).toBe('unclear');
  });

  it('[CFV-06] a title and a line with the same check fit, and with another PR they are unclear (valid, invalid)', () => {
    expect(check(TITLE, 'Event-check: ci-finished pr=5161')).toStrictEqual(finished);
    expect(check(TITLE, 'Event-check: ci-finished pr=5162')).toBe('unclear');
  });

  it('[CFV-07] CI with success, failure and timed_out happened, and the evidence holds the head and the link (valid)', () => {
    for (const status of ['success', 'failure', 'timed_out']) {
      const found = judgeEvent(finished, pull(run('CI', status)));
      expect(found?.said).toBe(
        `the workflow CI finished on head 8225d1c18 of PR #5161 with \`${status}\`.`,
      );
      expect(found?.lines).toStrictEqual([`Head: ${HEAD}`, 'Check: https://checks/1']);
    }
  });

  it('distinguishes a commit status from both workflow and job runs', () => {
    const ci = { ...run('CI', 'success', null), source: 'status' as const };
    const job = { ...ci, name: 'Verdict' };
    expect(happens(finished, pull(ci))).toBe(false);
    expect(happens(passed, pull(job))).toBe(false);
  });

  it('[CFV-08] no CI check, a pending one, one ended and one pending, and only cancelled did not happen (invalid)', () => {
    const cases = [
      pull(),
      pull(run('CI', 'in_progress')),
      pull(run('CI', 'success'), run('CI', 'queued', 2)),
      pull(run('CI', 'cancelled')),
    ];
    expect(cases.map((facts) => happens(finished, facts))).toStrictEqual(cases.map(() => false));
  });

  it('[CFV-09] a check "CI RED", "ci" or "Verdict" is not CI (invalid)', () => {
    const facts = pull(run('CI RED', 'success'), run('ci', 'success'), run('Verdict', 'success'));
    expect(happens(finished, facts)).toBe(false);
  });

  it('[CFV-10] ci-job-passed: success on the named head happened, and a failed job and another head did not (valid, invalid)', () => {
    expect(happens(passed, pull(run('Verdict', 'success')))).toBe(true);
    expect(happens(passed, pull(run('Verdict', 'success'), run('Verdict', 'failure', 2)))).toBe(
      false,
    );
    expect(happens(passed, pull(run('Verdict', 'failure', 2), run('Verdict', 'success')))).toBe(
      false,
    );
    expect(happens({ ...passed, head: 'fffffff' }, pull(run('Verdict', 'success')))).toBe(false);
  });

  it('[CFV-11] a sha of 6 digits is unclear, and one of 7 and one of 40 fit (valid, invalid)', () => {
    const at = (head: string) => lined(`Event-check: ci-job-passed pr=1 head=${head} job=CI`);
    expect(at('a'.repeat(6))).toBe('unclear');
    expect(at('a'.repeat(7))).not.toBe('unclear');
    expect(at('a'.repeat(40))).not.toBe('unclear');
  });

  it('[CFV-12] main-holds: the whole line fits with spaces at its ends, and a longer line and a missing file do not (valid, invalid)', () => {
    expect(judgeEvent(holds, main('a\n  ### Table  \n'))?.lines).toStrictEqual([
      `Commit: ${HEAD}`,
      'Line 2 of `docs/a.md`',
    ]);
    expect(happens(holds, main('### Table of things'))).toBe(false);
    expect(happens(holds, main(undefined))).toBe(false);
  });

  it('[CFV-13] a path with "..", a "/" at its start, a ":" or a "-" at its start is unclear (invalid)', () => {
    const paths = ['a/../b', '/etc/passwd', 'main:a.md', '-x'];
    const found = paths.map((path) => lined(`Event-check: main-holds file=${path} line=x`));
    expect(found).toStrictEqual(paths.map(() => 'unclear'));
  });

  it('[CFV-14] a line in an HTML comment, and one in a code block that shows another code block, are unclear (invalid)', () => {
    const line = 'Event-check: ci-finished pr=5161';
    expect(lined('<!--', line, '-->')).toBe('unclear');
    expect(lined('a note <!-- hidden', line, 'end -->')).toBe('unclear');
    expect(lined('```md', '```sh', line, '```')).toBe('unclear');
    expect(lined('````md', '```', line, '```', '````')).toBe('unclear');
  });

  it('[CFV-15] a line after a closed comment or a closed code block is unclear, and one before them gives its check (invalid, valid)', () => {
    const line = 'Event-check: ci-finished pr=5161';
    const forms = [['<!-- a note -->'], ['<!--', 'a note', '-->'], ['```md', '```sh', '````']];
    for (const form of forms) {
      expect(lined(...form, line)).toBe('unclear');
      expect(lined(line, ...form)).toStrictEqual(finished);
    }
  });

  it('[CFV-16] each sign before the line that can hide it or show it as a sample makes it unclear, also with a title that names the same check (invalid)', () => {
    const line = 'Event-check: ci-finished pr=5161';
    const signs = [
      '~~~',
      '- ```',
      '```one``` line',
      '    code',
      '\tcode',
      '  \tcode',
      '> a quote',
      '<details>',
      '<pre>',
      '</pre>',
      '<?note',
      'a code span `over',
      'Inline `<!--` here.',
    ];
    for (const sign of signs) {
      expect(lined(sign, '', line)).toBe('unclear');
      expect(check(TITLE, [sign, '', line].join('\n'))).toBe('unclear');
    }
    for (const plain of [
      '## A heading',
      '- a point with `code`',
      '1 < 2, and a -> b',
      '   three',
    ]) {
      expect(lined(plain, '', line)).toStrictEqual(finished);
    }
  });
});
