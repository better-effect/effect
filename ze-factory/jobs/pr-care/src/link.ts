import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { linesOutsideCode } from '@better-effect/tools-pick';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import { isSyncPull } from './pull-facts.ts';
import type { PullFacts } from './pull-facts.ts';

const REMOTE_PREFIX = 'origin/';
const ISSUE_BRANCH = Object.freeze(/^issue-([1-9]\d*)$/u);
const RED_SHA_LINE = 'RED-SHA:';

export function mayWriteOn({ process, input: { pull, baseRef } }: PullFacts): boolean {
  return (
    !process &&
    pull.sameRepository &&
    pull.trusted &&
    !isSyncPull(pull) &&
    pull.baseBranch === baseRef.replace(REMOTE_PREFIX, '')
  );
}

export function freshPullStands(
  ports: JobPassPorts,
  { number, headSha, input }: PullFacts,
): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('pr-care-fresh-pull')(async (ctx): Promise<boolean> => {
    const pull = await ctx.use(ports.tracker.pull(number));
    return (
      pull.state === 'open' &&
      pull.trusted &&
      pull.headRepository.toLowerCase() === ports.setup.repository.toLowerCase() &&
      pull.branch === input.pull.branch &&
      pull.headSha === headSha &&
      pull.body === input.pull.body
    );
  });
}

function isExact(line: string, issue: number): boolean {
  return new RegExp(`^closes #${String(issue)}[ \\t]*$`, 'iu').test(line);
}

function exactAt(lines: readonly string[], issue: number, raw = lines): number {
  return lines.findIndex(
    (line, at) =>
      isExact(line, issue) &&
      isExact(raw[at] ?? '', issue) &&
      linesOutsideCode(lines.slice(0, at + 1)).length > linesOutsideCode(lines.slice(0, at)).length,
  );
}

const withoutComments = (body: string): string =>
  body.replaceAll(/<!--[^]*?(?:-->|$)/gu, (found) => found.replaceAll(/[^\r\n]/gu, ''));

const seenLines = (body: string): readonly string[] => withoutComments(body).split(/\r?\n/u);

export function showsClosing(body: string, issue: number): boolean {
  return exactAt(seenLines(body), issue) !== -1;
}

const movesWith = (line: string | undefined): boolean =>
  line !== undefined && line.startsWith(RED_SHA_LINE) && !/<!--(?![^]*?-->)/u.test(line);

export function linkedBodyOf(body: string, issue: number): string {
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body === '' ? [] : body.split(/\r?\n/u);
  const at = exactAt(seenLines(body), issue, lines);
  if (at === 0) return body;
  if (at === -1) return [`Closes #${String(issue)}`, ...lines].join(eol);
  const count = movesWith(lines[at + 1]) ? 2 : 1;
  const rest = [...lines];
  const moved = rest.splice(at, count);
  return [...moved, ...rest].join(eol);
}

function startsClosing(body: string, issue: number): boolean {
  const form = new RegExp(
    `^(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?[ \\t]+#${String(issue)}(?=[ \\t]*$|[.,;])`,
    'iu',
  );
  return linesOutsideCode(body.split(/\r?\n/u)).some((line) => form.test(line));
}

function namesIssue(body: string, issue: number): boolean {
  return new RegExp(`(?:#|\\bissues/|\\bGH-|\\bissue[ \\t]+)${String(issue)}(?!\\d)`, 'iu').test(
    body,
  );
}

function branchIssue({ input: { pull } }: PullFacts): number | undefined {
  const issue = ISSUE_BRANCH.exec(pull.branch)?.[1];
  if (issue === undefined || namesIssue(pull.body, Number(issue))) return undefined;
  return Number(issue);
}

function namedIssue(facts: PullFacts): number | undefined {
  const { link, input } = facts;
  const seen = withoutComments(input.pull.body);
  switch (link.kind) {
    case 'linked':
      return showsClosing(input.pull.body, link.issue) ? link.issue : undefined;
    case 'other-form': {
      const [issue, ...others] = link.issues;
      if (issue === undefined || others.length > 0) return undefined;
      return startsClosing(seen, issue) ? issue : undefined;
    }
    case 'no-issue':
      return branchIssue(facts);
    case 'not-open':
      return undefined;
    default:
      return link satisfies never;
  }
}

function linkedBodyFor(facts: PullFacts, isOpen: (issue: number) => boolean): string | undefined {
  if (!mayWriteOn(facts)) return undefined;
  const issue = namedIssue(facts);
  if (issue === undefined || !isOpen(issue)) return undefined;
  const body = linkedBodyOf(facts.input.pull.body, issue);
  return body === facts.input.pull.body ? undefined : body;
}

export function linkPull(
  ports: JobPassPorts,
  facts: PullFacts,
  isOpen: (issue: number) => boolean,
): Op<'linked' | 'stands', JobFault> {
  return op<{ errors: JobFault }>('pr-care-link')(async (ctx): Promise<'linked' | 'stands'> => {
    const body = linkedBodyFor(facts, isOpen);
    if (body === undefined || !(await ctx.use(freshPullStands(ports, facts)))) return 'stands';
    await ctx.use(ports.tracker.editPullBody(facts.number, body));
    return 'linked';
  });
}
