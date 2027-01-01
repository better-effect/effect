import { describe, expect, it } from '@rstest/core';
import { SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { linkedBodyOf, showsClosing } from '../src/link.ts';
import { factsOfRow, passOf, rig, summaryText, writesOf } from './support/rig.ts';
import type { PullSeed, Rig } from './support/rig.ts';

const edits = (r: Rig): readonly (readonly unknown[])[] =>
  writesOf(r, 'editPullBody').map((write) => write.args);

const CONTROL: PullSeed = { number: 80, body: 'Fixes #8' };
const CONTROL_EDIT: readonly unknown[] = [80, 'Closes #8\nFixes #8'];

describe('the closing line of a PR: unit tests generated from this BDD description: Given a PR whose body does not start with its closing line, When a pass runs, Then the line stands first where the body names one open issue for sure, and nothing is written where it does not', () => {
  it('[PCL-01] a closing line at the end moves to line 1 and every other line stays, and a second pass writes nothing (valid)', async () => {
    const body = '## What\n\nThe gate reads the lockfile.\n\n## Checks\n\n- lint\n\nCloses #7';
    const moved = 'Closes #7\n## What\n\nThe gate reads the lockfile.\n\n## Checks\n\n- lint\n';
    const r = rig({
      pulls: [
        { number: 70, body },
        { number: 90, body: 'Text.\ncloses #9\nMore.' },
      ],
      issues: [{ number: 7 }, { number: 9, labels: ['stage:red'] }],
    });
    await passOf(r);
    expect(edits(r)).toStrictEqual([
      [70, moved],
      [90, 'closes #9\nText.\nMore.'],
    ]);
    r.board.pulls = r.board.pulls.map((pull) => ({
      ...pull,
      body: r.tracker.pullOf(pull.number)?.body ?? '',
    }));
    await passOf(r);
    expect(edits(r)).toHaveLength(2);
    const cased = rig({
      pulls: [{ number: 70, body, fresh: { headRepository: SAMPLE_REPOSITORY.toUpperCase() } }],
      issues: [{ number: 7 }],
    });
    await passOf(cased);
    expect(edits(cased)).toStrictEqual([[70, moved]]);
    const spelled = rig({ pulls: [{ number: 70, body }], issues: [{ number: 7 }] });
    const repository = SAMPLE_REPOSITORY.toUpperCase();
    const setup = { ...spelled.ports.setup, repository };
    await passOf({ ...spelled, ports: { ...spelled.ports, setup } });
    expect(edits(spelled)).toStrictEqual([[70, moved]]);
    const spaced = rig({
      pulls: [
        { number: 70, body: 'Text\nCloses #7 \t' },
        { number: 80, body: 'Closes #8\r\nText\nMore' },
      ],
      issues: [{ number: 7 }, { number: 8 }],
    });
    const plan = await passOf(spaced);
    expect(edits(spaced)).toStrictEqual([[70, 'Closes #7 \t\nText']]);
    expect(summaryText(plan)).toContain(', 1 linked');
    const fenced = rig({
      pulls: [{ number: 70, body: '```\nCloses #7\n```\nCloses #7' }],
      issues: [{ number: 7 }],
    });
    await passOf(fenced);
    expect(edits(fenced)).toStrictEqual([[70, 'Closes #7\n```\nCloses #7\n```']]);
  });

  it('[PCL-02] a RED-SHA line just after the closing line moves with it, another one stays, and CRLF stays (valid)', async () => {
    const r = rig({
      pulls: [
        { number: 70, body: 'Intro\r\n\r\nCloses #7\r\nRED-SHA: abc1234\r\nTail' },
        { number: 80, body: 'RED-SHA: abc1234\nText\nCloses #8' },
      ],
      issues: [{ number: 7 }, { number: 8 }],
    });
    await passOf(r);
    expect(edits(r)).toStrictEqual([
      [70, 'Closes #7\r\nRED-SHA: abc1234\r\nIntro\r\n\r\nTail'],
      [80, 'Closes #8\nRED-SHA: abc1234\nText'],
    ]);
  });

  it('[PCL-03] the branch issue-12 with a body that does not name #12 gets the line and no comment, and another branch name does not (valid, invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 70, branch: 'issue-12', body: 'Work, see #120.' },
        { number: 71, branch: 'issue-13-fix', body: 'Work.' },
        { number: 72, branch: 'issue-3562-night-run-fixes', body: 'Work.' },
      ],
      issues: [{ number: 12 }, { number: 13 }, { number: 3562 }],
    });
    await passOf(r);
    expect(edits(r)).toStrictEqual([[70, 'Closes #12\nWork, see #120.']]);
    expect(writesOf(r, 'postComment').map((write) => write.args[0])).toStrictEqual([71, 72]);
  });

  it('[PCL-04] two numbers, a number in a code block and a closed issue give no write (invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 70, body: 'Fixes #5, #6' },
        { number: 71, body: 'Text\n```\nFixes #5\n```' },
        { number: 72, body: 'Fixes #9' },
        { number: 73, body: 'Text\n```\nCloses #5\n```' },
        CONTROL,
      ],
      issues: [{ number: 5 }, { number: 6 }, { number: 9, closed: true }, { number: 8 }],
    });
    await passOf(r);
    expect(edits(r)).toStrictEqual([CONTROL_EDIT]);
  });

  it('[PCL-18] a line that starts with the closing word and names one open issue gets a first line Closes #n, the old line stays and no comment comes (valid, invalid)', async () => {
    const open = rig({
      pulls: [{ number: 70, body: 'Closes #5. Refs #6.' }],
      issues: [{ number: 5 }, { number: 6 }],
    });
    await passOf(open);
    expect(writesOf(open)).toStrictEqual([
      { method: 'editPullBody', args: [70, 'Closes #5\nCloses #5. Refs #6.'] },
    ]);
    const shut = rig({
      pulls: [{ number: 70, body: 'Closes #5. Refs #6.' }, CONTROL],
      issues: [{ number: 5, closed: true }, { number: 6 }, { number: 8 }],
    });
    await passOf(shut);
    expect(edits(shut)).toStrictEqual([CONTROL_EDIT]);
    const forms = rig({
      pulls: [
        { number: 70, body: 'resolved: #5; the rest later' },
        { number: 90, body: 'Text\nFix #9, and more' },
      ],
      issues: [{ number: 5 }, { number: 9 }],
    });
    await passOf(forms);
    expect(edits(forms)).toStrictEqual([
      [70, 'Closes #5\nresolved: #5; the rest later'],
      [90, 'Closes #9\nText\nFix #9, and more'],
    ]);
    const words = ['close', 'closed', 'fix', 'fixes', 'fixed', 'resolve', 'resolves', 'resolved'];
    for (const word of words) {
      const body = `${word} #5.`;
      const r = rig({ pulls: [{ number: 70, body }], issues: [{ number: 5 }] });
      await passOf(r);
      expect(edits(r)).toStrictEqual([[70, `Closes #5\n${body}`]]);
    }
  });

  it('[PCL-21] a sentence that only names the issue gives no write (invalid)', async () => {
    const said = [
      'This does not close #5.',
      'It will close #5 later.',
      'Part of the work that fixes #5',
      'Closes #5 and more work follows',
    ];
    const named = [
      'Refs #12, part 1 of 2',
      'Part of https://github.com/better-effect/effect/issues/12',
      'Part of GH-12',
      'Step 2 of issue 12',
      'Part of gh-12',
      'Issue 12, step 3',
    ];
    for (const body of said) {
      const r = rig({
        pulls: [{ number: 70, body }, CONTROL],
        issues: [{ number: 5 }, { number: 8 }],
      });
      await passOf(r);
      expect(edits(r)).toStrictEqual([CONTROL_EDIT]);
    }
    for (const body of named) {
      const r = rig({
        pulls: [{ number: 70, branch: 'issue-12', body }, CONTROL],
        issues: [{ number: 12 }, { number: 8 }],
      });
      await passOf(r);
      expect(edits(r)).toStrictEqual([CONTROL_EDIT]);
    }
  });

  it('[PCL-05] a process PR, a fork, an untrusted author, a sync PR, another base and a PR that changed in between get no write (invalid, exceptional)', async () => {
    const guarded: readonly Partial<PullSeed>[] = [
      { files: ['AGENTS.md'] },
      { fork: true },
      { stranger: true },
      { stranger: true, fresh: { trusted: true } },
      { branch: 'sync/specs' },
      { base: 'next' },
      { base: null },
      { fresh: { body: 'Fixes #5\nand more' } },
      { fresh: { headSha: 'e'.repeat(40) } },
      { fresh: { state: 'merged' } },
      { fresh: { trusted: false } },
      { fresh: { headRepository: 'other/fork' } },
      { fresh: { branch: 'sync/specs' } },
    ];
    for (const change of guarded) {
      const r = rig({
        pulls: [{ number: 70, body: 'Fixes #5', ...change }],
        issues: [{ number: 5 }],
      });
      await passOf(r);
      expect(edits(r)).toStrictEqual([]);
    }
    const free = rig({ pulls: [{ number: 70, body: 'Fixes #5' }], issues: [{ number: 5 }] });
    const plan = await passOf(free);
    expect(edits(free)).toStrictEqual([[70, 'Closes #5\nFixes #5']]);
    expect(factsOfRow(plan, 70)).toStrictEqual(['other-form']);
  });

  it('[PCL-26] a closing line in an HTML comment, in a quote or in a code block gives no write, and one behind a comment moves (invalid, valid)', async () => {
    const bodies = [
      'Text\n<!--\nCloses #5\n-->\nEnd',
      'Text\n<!-- a template\nFixes #5\n-->',
      'Text\n<!--\nCloses #5',
      'Text\n> Closes #5.',
      'It does not close #5.\n```\nFixes #5\n```',
      'Text\n```\nCloses #5.\n```',
    ];
    for (const body of bodies) {
      const r = rig({
        pulls: [{ number: 70, body }, CONTROL],
        issues: [{ number: 5 }, { number: 8 }],
      });
      await passOf(r);
      expect(edits(r)).toStrictEqual([CONTROL_EDIT]);
    }
    const behind = rig({
      pulls: [{ number: 70, body: '<!--\nCloses #6\n-->\nCloses #5' }],
      issues: [{ number: 5 }, { number: 6 }],
    });
    await passOf(behind);
    expect(edits(behind)).toHaveLength(0);
    const own = rig({
      pulls: [{ number: 70, body: '<!-- a\nb -->\nCloses #5' }],
      issues: [{ number: 5 }],
    });
    await passOf(own);
    expect(edits(own)).toStrictEqual([[70, 'Closes #5\n<!-- a\nb -->']]);
    const twice = rig({
      pulls: [{ number: 70, body: '<!--\nCloses #5\n-->\nText\nCloses #5' }],
      issues: [{ number: 5 }],
    });
    await passOf(twice);
    expect(edits(twice)).toStrictEqual([[70, 'Closes #5\n<!--\nCloses #5\n-->\nText']]);
  });

  it('[PCL-27] a read that fails before the write gives no write, and the row and the summary say so (exceptional)', async () => {
    const r = rig({ pulls: [{ number: 70, body: 'Fixes #5' }], issues: [{ number: 5 }] });
    r.tracker.failNext('pull', 'outage');
    const plan = await passOf(r);
    expect(writesOf(r)).toStrictEqual([]);
    expect(factsOfRow(plan, 70)).toStrictEqual(['other-form', 'not-read']);
    expect(summaryText(plan)).toContain('1 not read');
  });
});
describe('comments, example code and line endings in the PR body', () => {
  it('[PCL-33] [regression] comment fragments around a closing line stay in the body (valid)', () => {
    for (const body of [
      'Text\nCloses #5 <!-- x -->',
      'Text\nCloses #5 <!-- a\nb -->\nEnd',
      'Text\n<!-- x -->Closes #5',
      'Text\n<!-- a\nb -->Closes #5',
      'Closes #5 <!-- x -->\nText',
    ]) {
      const moved = `Closes #5\n${body}`;
      expect(linkedBodyOf(body, 5)).toBe(moved);
      expect(linkedBodyOf(moved, 5)).toBe(moved);
    }
    expect(linkedBodyOf('Closes #5 <!-- a -->\nText\nCloses #5', 5)).toBe(
      'Closes #5\nCloses #5 <!-- a -->\nText',
    );
    expect(linkedBodyOf('Text\nCloses #5\nRED-SHA: a <!--\nb -->', 5)).toBe(
      'Closes #5\nText\nRED-SHA: a <!--\nb -->',
    );
    expect(linkedBodyOf('Text\nCloses #5\nRED-SHA: a <!-- x -->', 5)).toBe(
      'Closes #5\nRED-SHA: a <!-- x -->\nText',
    );
    expect(linkedBodyOf('T\r\nCloses #5 <!-- x -->', 5)).toBe(
      'Closes #5\r\nT\r\nCloses #5 <!-- x -->',
    );
    expect(showsClosing('Closes #5 <!-- x -->', 5)).toBe(true);
  });
  it('[PCL-34] a comment opener shown as code leaves the closing line visible (valid)', async () => {
    for (const text of [
      '<!--\n```\n-->',
      'Example `span <!--\nend`\n',
      'It reads `<!-- red-files` lines.\n',
      '```\n<!--\n```',
      '~~~html\n<!--\n~~~',
      '``a ` <!--``',
      '    <!--',
      '\t<!--',
    ]) {
      const r = rig({
        pulls: [{ number: 70, body: `${text}\nCloses #5` }],
        issues: [{ number: 5 }],
      });
      await passOf(r);
      expect(writesOf(r)).toStrictEqual([
        { method: 'editPullBody', args: [70, `Closes #5\n${text}`] },
      ]);
    }
  });
  it('[PCL-35] a hidden example cannot trigger adoption, an update or a conflict return (invalid)', async () => {
    for (const body of [
      'intro ` unmatched\n<!-- `\nCloses #5\n-->',
      'intro ` unmatched\n<!-- `\nCloses #5',
      'Example `span <!--\nCloses #5\nend`',
      'Text\n<!--\nCloses #5\n-->',
      'Text\n<!--\nCloses #5',
      '`<!--` <!--\nCloses #5\n-->',
      '<!--\n```\n<!--\n```\nCloses #5\n-->',
      '```\ncode\n```js\nCloses #5\n```',
    ]) {
      expect(showsClosing(body, 5)).toBe(false);
      for (const labels of [[], ['stage:green'], ['stage:code-review']]) {
        const r = rig({
          pulls: [{ number: 70, body, behind: 51, conflict: labels.includes('stage:code-review') }],
          issues: [{ number: 5, labels }],
        });
        await passOf(r);
        expect(writesOf(r)).toStrictEqual([]);
      }
    }
  });
  it('[PCL-37] a hidden closing word cannot trigger a request to change the PR body (invalid)', async () => {
    for (const body of [
      'Text\n<!-- a template\nFixes #5\n-->',
      '<!-- Closes #5. -->',
      '<!--\nCloses #5',
      'An unmatched ` then <!--\nCloses #5\n-->',
    ]) {
      const r = rig({ pulls: [{ number: 70, body }], issues: [{ number: 5, closed: true }] });
      await passOf(r);
      expect(writesOf(r)).toStrictEqual([]);
    }
  });
  it('[PCL-36] a mixed body keeps each original separator on the remaining lines (valid)', () => {
    expect(linkedBodyOf('a\r\nb\nCloses #5\nc\nd', 5)).toBe('Closes #5\na\r\nb\nc\nd');
    expect(linkedBodyOf('a\nb\r\nc\nCloses #5', 5)).toBe('Closes #5\na\nb\r\nc');
    expect(linkedBodyOf('a\nb\r\nc\nCloses #5\r\nRED-SHA: f', 5)).toBe(
      'Closes #5\r\nRED-SHA: f\na\nb\r\nc',
    );
  });

  it('[PCL-38] a fence inside a hidden closing example cannot cause a request or a different issue link', async () => {
    for (const branch of ['topic', 'issue-6']) {
      for (const body of ['<!--\n```\nCloses #5\n-->', '<!--\n```\n**Closes** #5\n-->']) {
        const r = rig({
          pulls: [{ number: 70, body, branch }],
          issues: [{ number: 5 }, { number: 6 }],
        });
        await passOf(r);
        expect(writesOf(r)).toStrictEqual([]);
      }
    }
  });
});
