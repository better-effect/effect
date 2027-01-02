import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import {
  holdsCheckCommand,
  kindTargetOf,
  saysPersonBuilds,
  waitsForPerson,
} from '../src/intake-signs.ts';

const EVENT = 'event: the build finishes';
const SENTENCE = 'A person builds this issue.';
const TRACKING = { label: 'kind:tracking', inPlan: false };
const PERSON = { label: 'kind:person-built', inPlan: false };

const CHECK_5086 =
  'gh api "repos/better-effect/effect/commits/$(gh api repos/better-effect/effect/pulls/5006 --jq .head.sha)/check-runs?per_page=100" --jq \'[.check_runs[] | select(.name == "CI" and .status == "completed")] | length\'';
const CHECK_5129 =
  'gh api "repos/better-effect/effect/commits/$(gh pr view 5056 -R better-effect/effect --json headRefOid --jq .headRefOid)/check-runs?check_name=CI&filter=latest" --jq \'.check_runs[].status\'';
const CHECK_5213 =
  'gh run list -R better-effect/effect --workflow ci.yml --commit "$(gh pr view 5125 -R better-effect/effect --json headRefOid --jq .headRefOid)" --limit 1 --json status --jq \'.[0].status\'';
const CHECK_5214 =
  'gh pr checks 5161 -R better-effect/effect --json name,state --jq \'.[] | select(.name == "CI") | .state\'';

function fenced(...lines: readonly string[]): string {
  return ['## Check command', '', '```sh', ...lines, '```', '', 'Happened: it prints 1.'].join(
    '\n',
  );
}

function targetOf(title: string, labels: readonly string[], body = '') {
  return kindTargetOf({ title, labels, body });
}

function commentsOf(
  ...entries: readonly (readonly [string, boolean?])[]
): readonly TrackerComment[] {
  return entries.map(([body, trusted = true], index) => {
    const at = `2026-12-27T1${String(index)}:00:00Z`;
    return {
      id: 10 + index,
      url: `https://github.com/octo/repo/issues/1#issuecomment-${String(10 + index)}`,
      author: trusted ? 'octo' : 'stranger',
      createdAt: at,
      updatedAt: at,
      body,
      trusted,
    };
  });
}

describe('intake signs: the texts of an issue that name its kind label, the check command of an event and the open question for a person', () => {
  it('[KSI-01] an event title asks for the tracking label with no stage, with a wait for the owner and in plan (valid)', () => {
    expect([
      targetOf(EVENT, []),
      targetOf(EVENT, ['wait:owner', 'priority:P2']),
      targetOf(EVENT, ['stage:plan', 'wait:owner']),
      targetOf(EVENT, ['kind:tracking']),
    ]).toStrictEqual([TRACKING, TRACKING, { label: 'kind:tracking', inPlan: true }, TRACKING]);
  });

  it('[KSI-02] an event with another stage, two stages or a decision, and a title that only looks like one, ask for nothing (invalid)', () => {
    expect([
      targetOf(EVENT, []),
      targetOf(EVENT, ['stage:red']),
      targetOf(EVENT, ['stage:plan', 'stage:red']),
      targetOf(EVENT, ['kind:decision']),
      targetOf(EVENT, ['stage:plan', 'kind:decision']),
      targetOf('Event: the build finishes', []),
      targetOf('events: the build finishes', []),
    ]).toStrictEqual([TRACKING, undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  it('[KSI-03] the sentence of a person is found in bold, in a quote, in a list, at the end of a line, after a sentence and with CRLF (valid)', () => {
    const bodies = [
      '**A person builds this issue.** No role takes it in or claims it.',
      '> The owner builds this issue through his desk.\n> A person builds this issue: the owner.',
      '- A person builds this.\n- Another line.',
      'First line.\nThe owner builds this issue',
      'Before any code. **A person builds this. No role takes it in or claims it.**',
      'First line.\r\nA person builds this\r\nLast line.',
      '_The owner builds this!_',
      'Wait? A person builds this.',
      `${SENTENCE}\n${SENTENCE}`,
    ];
    expect(bodies.map((body) => saysPersonBuilds(body))).toStrictEqual(bodies.map(() => true));
    expect(bodies.map((body) => targetOf('Issue 1', ['priority:P2'], body))).toStrictEqual(
      bodies.map(() => PERSON),
    );
  });

  it('[KSI-04] a near miss of the sentence, or the sentence in code or quotation marks, is not found (invalid)', () => {
    const bodies = [
      'A person builds this page.',
      'A person builds this one.',
      'A person builds it.',
      'An issue whose text says that a person builds this issue.',
      `Write \`${SENTENCE}\` under the first line.`,
      `The line "${SENTENCE}" is the mark.`,
      `\`\`\`text\n${SENTENCE}\n\`\`\``,
      'This needs a person only at `merge`.',
      '',
    ];
    expect(saysPersonBuilds(SENTENCE)).toBe(true);
    expect(bodies.map((body) => saysPersonBuilds(body))).toStrictEqual(bodies.map(() => false));
    expect(bodies.map((body) => targetOf('Issue 1', [], body))).toStrictEqual(
      bodies.map(() => undefined),
    );
  });

  it('[KSI-05] the sentence on an issue with a stage, on an epic or on a release asks for nothing (invalid)', () => {
    expect([
      targetOf('Issue 1', ['priority:P2'], SENTENCE),
      targetOf('Issue 1', ['stage:plan'], SENTENCE),
      targetOf('Issue 1', ['stage:red'], SENTENCE),
      targetOf('Issue 1', ['epic'], SENTENCE),
      targetOf('Issue 1', ['release'], SENTENCE),
      targetOf('Issue 1', ['wait:owner'], SENTENCE),
      targetOf('Issue 1', ['kind:decision'], SENTENCE),
      targetOf('Issue 1', ['blocked'], SENTENCE),
    ]).toStrictEqual([PERSON, ...Array.from({ length: 7 }, () => undefined)]);
  });

  it('[KSI-06] the check blocks of #5086, #5129, #5213 and #5214, and each allowed start of a command, are check commands (valid)', () => {
    const commands = [
      CHECK_5086,
      CHECK_5129,
      CHECK_5213,
      CHECK_5214,
      'gh api repos/octo/repo/pulls/1',
      'gh pr view 1',
      'gh pr checks 1',
      'gh pr list --state open',
      'gh run view 7',
      'gh run list --limit 1',
      'gh issue view 1',
      'gh issue list --state open',
      "gh pr view 1 --jq '.a; .b & .c < .d > .e | .f -X -f --input'",
    ];
    const bodies = [
      ...commands.map((command) => fenced(command)),
      fenced('# prints the state', 'gh pr view 1'),
      fenced('gh pr view 1').replaceAll('\n', '\r\n'),
    ];
    expect(bodies.map((body) => holdsCheckCommand(body))).toStrictEqual(bodies.map(() => true));
  });

  it('[KSI-07] a write, a chain, a redirect, two commands, a fence with no end and an inline command are no check command (invalid)', () => {
    const commands = [
      'git worktree move .worktrees/green-489 ../kept-green-489',
      'pnpm nx run tools:changed-lint',
      'gh pr close 1',
      'gh api -X POST repos/octo/repo/issues',
      'gh api --method DELETE repos/octo/repo',
      'gh api -f title=x repos/octo/repo/issues',
      'gh api -F body=x repos/octo/repo/issues',
      'gh api --field title=x repos/octo/repo/issues',
      'gh api --raw-field title=x repos/octo/repo/issues',
      'gh api --input body.json repos/octo/repo/issues',
      'gh api -XDELETE repos/octo/repo',
      'gh api --method=DELETE repos/octo/repo',
      'gh api --field=title=x repos/octo/repo/issues',
      'gh api --input=body.json repos/octo/repo/issues',
      'gh pr view 1 && gh pr close 1',
      'gh pr view 1; gh pr close 1',
      'gh pr view 1 | sh',
      'gh pr view 1 & sleep 1',
      'gh pr view 1 > out.txt',
      'gh api repos/octo/repo < body.json',
      'gh pr view `gh pr close 1`',
      'gh api repos/octo/repo $(gh pr close 1)',
    ];
    const bodies = [
      ...commands.map((command) => fenced(command)),
      fenced('gh pr view 1', 'gh pr view 2'),
      '```sh\ngh pr view 1',
      'Run `gh pr view 1` to see it.',
      '',
    ];
    expect(holdsCheckCommand(fenced('gh pr view "$(gh pr view 1)"'))).toBe(true);
    expect(bodies.map((body) => holdsCheckCommand(body))).toStrictEqual(bodies.map(() => false));
  });

  it('[KSI-08] a question stays open until a trusted answer, and two questions with one answer stay open (valid, invalid)', () => {
    const question = '## Q12: Should the event close?';
    const answer = 'ANSWER (owner, 27 Dec 2026): yes';
    const open = [
      commentsOf([question]),
      commentsOf(['QUESTION']),
      commentsOf(['NEEDS-HUMAN escalation stage=plan rounds=3']),
      commentsOf([question], [question], [answer]),
      commentsOf([question], [answer], [question]),
      commentsOf([answer], [question]),
      commentsOf([question], [answer, false]),
      commentsOf([question], ['ANSWER to the round-1 finding on V-32']),
    ];
    const closed = [
      commentsOf(),
      commentsOf([question], [answer]),
      commentsOf([question], ['ANSWER Q12 (owner, 27 Dec 2026): yes']),
      commentsOf([question], ['SETTLED by DL-1: close it']),
      commentsOf(['NEEDS-HUMAN stage-conflict labels=a,b'], ['APPROVED BY A PERSON DL-600']),
      commentsOf(['QUESTION'], ['REJECTED BY A PERSON DL-601']),
      commentsOf([question, false]),
      commentsOf(['A plain note.']),
    ];
    expect(open.map((comments) => waitsForPerson(comments))).toStrictEqual(open.map(() => true));
    expect(closed.map((comments) => waitsForPerson(comments))).toStrictEqual(
      closed.map(() => false),
    );
  });
});
