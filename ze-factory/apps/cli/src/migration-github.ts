import type { Op } from '@better-effect/kernel';
import { op } from '@better-effect/kernel';
import { fingerprint, resolvedRow, sameResolution } from './migration-resolutions.ts';
import { recordOfJSON } from '@better-effect/tools-io';
import { request } from './label-sync.ts';
import { ContributeExit } from './exit-report.ts';
import { evidence, available, reviewSource, migrationRow, parseIssue } from './migration-plan.ts';
import type { MigrationPolicy, MigrationRow, OpenIssue } from './migration-plan.ts';

const ISSUE =
  'select(.pull_request == null) | {number,title,body:(.body // ""),labels:[.labels[].name],author:.user.login,createdAt:.created_at,available:(.state=="open" and (.assignees | length)==0)} | @json';
const REFS = '.[] | .ref';

export function migrationFailure(line: string): ContributeExit {
  return new ContributeExit({ code: 1, line });
}

function claims(repository: string) {
  return op<{ errors: ContributeExit }>('migration-claims')(async (ctx) => {
    const refs = await ctx.use(
      request(['--paginate', `repos/${repository}/git/matching-refs/heads/claim/`, '--jq', REFS]),
    );
    const claimed = new Set<number>();
    for (const ref of refs.trim().split('\n')) {
      if (ref === '' || ref.startsWith('refs/heads/claim/job-')) continue;
      const match = /^refs\/heads\/claim\/[\w-]+-(\d+)$/u.exec(ref);
      if (!match) return ctx.fail(migrationFailure('Unreadable claim reference'));
      claimed.add(Number(match[1]));
    }
    return claimed;
  });
}

type References = Map<number, ReadonlySet<number>>;

function filedNumbers(body: string): number[] {
  const targets: number[] = [];
  let fence = '';
  for (const line of body.split(/\r?\n/u)) {
    if (fence !== '') {
      if (line.trim().startsWith(fence) && line.trim().replaceAll(fence.charAt(0), '') === '')
        fence = '';
      continue;
    }
    fence = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1] ?? '';
    const list = /^Follow-up filed:[ \t]+(#[1-9]\d*(?:[ \t]*,[ \t]*#[1-9]\d*)*)/u.exec(line)?.[1];
    if (list === undefined) continue;
    for (const hit of list.matchAll(/#(\d+)/gu)) targets.push(Number(hit[1]));
  }
  return targets;
}

function filings(policy: MigrationPolicy, source: number, cache: References) {
  return op<{ errors: ContributeExit }>('migration-follow-up')(async (ctx) => {
    const found = cache.get(source);
    if (found !== undefined) return found;
    const path = `repos/${policy.repository}/issues/${String(source)}/comments?per_page=100`;
    const authors = JSON.stringify([...policy.maintainers, ...policy.bots]);
    const jq = `.[] | .user.login as $login | select(${authors} | index($login)) | {body} | @json`;
    const body = await ctx.use(request(['--paginate', path, '--jq', jq]));
    const targets = new Set<number>();
    for (const line of body.split('\n').filter(Boolean)) {
      const message = recordOfJSON(line)?.['body'];
      if (typeof message !== 'string')
        return ctx.fail(migrationFailure('Missing source comment body'));
      for (const number of filedNumbers(message)) targets.add(number);
    }
    cache.set(source, targets);
    return targets;
  });
}

function corroborated(
  policy: MigrationPolicy,
  issue: OpenIssue,
  row: MigrationRow,
  cache: References,
) {
  return op<{ errors: ContributeExit }>('migration-source')(async (ctx) => {
    if (policy.resolutions !== undefined) {
      if (!sameResolution(policy, issue, row)) return false;
      if (!row.add.includes('priority:P3')) return true;
    }
    if (!row.add.some((name) => name.startsWith('from:') || name === 'priority:P3')) return true;
    const source = reviewSource(policy, issue);
    if (!source) return false;
    return (await ctx.use(filings(policy, source.number, cache))).has(issue.number);
  });
}

function issueRows(policy: MigrationPolicy) {
  return op<{ errors: ContributeExit }>('migration-inventory')(async (ctx) => {
    if (policy.resolutions !== undefined) {
      const lines: string[] = [];
      for (const number of policy.resolutions.keys()) {
        const raw = await ctx.use(
          request([`repos/${policy.repository}/issues/${String(number)}`, '--jq', ISSUE]),
        );
        const issue = parseIssue(raw);
        if (issue?.number !== number)
          return ctx.fail(migrationFailure(`Missing issue #${String(number)}`));
        lines.push(raw);
      }
      return lines;
    }
    const path = `repos/${policy.repository}/issues?state=open&per_page=100&sort=created&direction=asc`;
    const lines = await ctx.use(request(['--paginate', path, '--jq', `.[] | ${ISSUE}`]));
    return lines.split('\n').filter(Boolean);
  });
}

function proposed(
  policy: MigrationPolicy,
  issue: OpenIssue,
  claimed: ReadonlySet<number>,
  cache: References,
) {
  return op<{ errors: ContributeExit }>('migration-proposal')(
    async (ctx): Promise<MigrationRow | 'held' | 'unchanged' | 'ambiguous'> => {
      const row = claimed.has(issue.number) ? 'held' : migrationRow(policy, issue);
      const result =
        typeof row === 'string' ||
        (await ctx.use(corroborated({ ...policy, resolutions: undefined }, issue, row, cache)))
          ? row
          : 'ambiguous';
      if (policy.resolutions === undefined) return result;
      const target = result === 'ambiguous' ? resolvedRow(policy, issue) : undefined;
      if (!target || !(await ctx.use(corroborated(policy, issue, target, cache))))
        return ctx.fail(
          migrationFailure(
            `#${String(issue.number)} must be ambiguous, unchanged since preview, eligible and correctly classified`,
          ),
        );
      return target;
    },
  );
}

export function preview(
  policy: MigrationPolicy,
  out: (line: string) => void,
): Op<readonly MigrationRow[], ContributeExit> {
  return op<{ errors: ContributeExit }>('migration-preview')(async (ctx) => {
    const lines = await ctx.use(issueRows(policy));
    const claimed = await ctx.use(claims(policy.repository));
    const rows: MigrationRow[] = [];
    const seen = new Set<number>();
    const cache: References = new Map();
    for (const line of lines) {
      const issue = parseIssue(line);
      if (!issue || seen.has(issue.number))
        return ctx.fail(migrationFailure('Unreadable or duplicate issue in migration inventory'));
      seen.add(issue.number);
      const row = await ctx.use(proposed(policy, issue, claimed, cache));
      if (typeof row === 'string')
        out(
          `#${String(issue.number)} ${row}${row === 'ambiguous' ? ` ${fingerprint(issue)}` : ''}`,
        );
      else {
        out(`#${String(row.number)} add [${row.add.join(', ')}] remove [${row.remove.join(', ')}]`);
        rows.push(row);
      }
    }
    out(
      `${String(rows.length)} changes across ${String(seen.size)} open issues in ${policy.repository}`,
    );
    return rows;
  });
}

export interface Edit {
  readonly row: MigrationRow;
  readonly label: string;
  readonly add: boolean;
  readonly before: readonly string[];
  readonly after: readonly string[];
}

export function position(
  policy: MigrationPolicy,
  edit: Edit,
  confirm = false,
): Op<'before' | 'after', ContributeExit> {
  return op<{ errors: ContributeExit }>('migration-read')(
    async (ctx): Promise<'before' | 'after'> => {
      const id = String(edit.row.number);
      const active = await ctx.use(claims(policy.repository));
      const raw = await ctx.use(
        request([`repos/${policy.repository}/issues/${id}`, '--jq', ISSUE]),
      );
      const issue = parseIssue(raw);
      if (
        !issue ||
        active.has(issue.number) ||
        !available(issue) ||
        evidence(issue) !== edit.row.evidence
      )
        return ctx.fail(
          migrationFailure(`#${id} is held, changed or unreadable. Reconcile before resuming.`),
        );
      if (confirm && !(await ctx.use(corroborated(policy, issue, edit.row, new Map()))))
        return ctx.fail(
          migrationFailure(`#${id} lost its source reference. Reconcile before resuming.`),
        );
      const current = JSON.stringify(issue.labels.toSorted());
      if (current === JSON.stringify(edit.before)) return 'before';
      if (current === JSON.stringify(edit.after)) return 'after';
      return ctx.fail(migrationFailure(`#${id} labels changed outside this migration`));
    },
  );
}

export function mutate(repository: string, edit: Edit, undo: boolean): Op<string, ContributeExit> {
  const endpoint = `repos/${repository}/issues/${String(edit.row.number)}/labels`;
  return edit.add !== undo
    ? request(['-X', 'POST', endpoint, '-f', `labels[]=${edit.label}`])
    : request(['-X', 'DELETE', `${endpoint}/${encodeURIComponent(edit.label)}`]);
}
