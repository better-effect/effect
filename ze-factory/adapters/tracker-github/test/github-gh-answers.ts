import { readFileSync } from 'node:fs';
import type { ExecOutput } from '@better-effect/zf-ports';
import {
  HOST_URL,
  REPOSITORY,
  SEED_SHA,
  nextNumber,
  notFound,
  ok,
  refused,
} from './github-world.ts';
import type { IssueRow, PullRow, World } from './github-world.ts';

type Handler = (world: World, args: readonly string[], found: readonly string[]) => ExecOutput;

interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  readonly handle: Handler;
}

export function valueAfter(args: readonly string[], flag: string): string | undefined {
  const at = args.indexOf(flag);
  return at < 0 ? undefined : args[at + 1];
}

function prefixed(args: readonly string[], prefix: string): string | undefined {
  return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function bodyOf(args: readonly string[]): string {
  const path = prefixed(args, 'body=@') ?? valueAfter(args, '--body-file') ?? '';
  return path === '' ? '' : readFileSync(path, 'utf8');
}

function numberOf(text: string | undefined): number {
  return Number(text ?? '');
}

function labelRows(issue: IssueRow): readonly { readonly name: string }[] {
  return issue.labels.map((name) => ({ name }));
}

function issueJSON(issue: IssueRow): string {
  return JSON.stringify({
    number: issue.number,
    id: issue.id,
    title: issue.title,
    html_url: `${HOST_URL}/issues/${String(issue.number)}`,
    state: 'open',
    labels: labelRows(issue),
    body: issue.body,
    created_at: '2026-12-18T10:00:00Z',
    assignees: [],
    user: { login: 'octo' },
    author_association: 'MEMBER',
    state_reason: null,
  });
}

function labelledRows(world: World, label: string): string {
  return world.issues
    .filter((row) => row.labels.includes(label))
    .map(
      (row) =>
        `${JSON.stringify({
          number: row.number,
          title: row.title,
          body: row.body,
          state: 'open',
          closed_at: null,
          labels: row.labels,
          user: { login: 'octo' },
          author_association: 'MEMBER',
          pull_request: false,
        })}\n`,
    )
    .join('');
}

function pullJSON(pull: PullRow): string {
  return JSON.stringify({
    number: pull.number,
    title: pull.title,
    html_url: `${HOST_URL}/pull/${String(pull.number)}`,
    body: pull.body,
    draft: pull.draft,
    state: 'open',
    merged: false,
    mergeable: true,
    mergeable_state: 'clean',
    user: { login: 'octo' },
    author_association: 'MEMBER',
    head: { ref: pull.branch, sha: pull.sha, repo: { full_name: 'octo/repo' } },
  });
}

function pullIssueJSON(pull: PullRow): string {
  return JSON.stringify({
    number: pull.number,
    state: 'open',
    body: pull.body,
    labels: pull.labels.map((name) => ({ name })),
    pull_request: { url: `${HOST_URL}/pull/${String(pull.number)}` },
  });
}

function labelHolder(world: World, found: readonly string[]): { labels: string[] } | undefined {
  const number = numberOf(found[1]);
  return (
    world.issues.find((row) => row.number === number) ??
    world.pulls.find((row) => row.number === number)
  );
}

function commentJSON(id: number, body: string): string {
  return JSON.stringify({
    id,
    html_url: `${HOST_URL}/c/${String(id)}`,
    user: { login: 'octo' },
    author_association: 'MEMBER',
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T10:00:00Z',
    body,
  });
}

const ROUTES: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo$/u,
    handle: () => ok('true\n'),
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)$/u,
    handle: (world, args, found) => {
      const issue = world.issues.find((row) => row.number === numberOf(found[1]));
      if (issue === undefined) {
        const pull = world.pulls.find((row) => row.number === numberOf(found[1]));
        return pull === undefined ? notFound() : ok(pullIssueJSON(pull));
      }
      return ok(args.includes('.id') ? `${String(issue.id)}\n` : issueJSON(issue));
    },
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)\/sub_issues\?per_page=100$/u,
    handle: (world, _args, found) =>
      world.issues.some((row) => row.number === numberOf(found[1])) ? ok('') : notFound(),
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/issues\?creator=([^&]+)&/u,
    handle: (world, _args, found) =>
      ok(
        world.issues
          .filter((row) => row.createdBy === decodeURIComponent(found[1] ?? ''))
          .map(
            (row) =>
              `${JSON.stringify({ number: row.number, title: row.title, state: 'open', created_at: '2026-12-18T10:00:00Z' })}\n`,
          )
          .join(''),
      ),
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/issues\?labels=([^&]+)&state=(open|closed)&/u,
    handle: (world, _args, found) =>
      ok(found[2] === 'open' ? labelledRows(world, decodeURIComponent(found[1] ?? '')) : ''),
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)\/events\?/u,
    handle: (world, _args, found) =>
      ok(
        world.events
          .filter((e) => e.number === Number(found[1]))
          .map((e) => JSON.stringify(e))
          .join('\n'),
      ),
  },
  {
    method: 'POST',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)\/labels$/u,
    handle: (world, args, found) => {
      const holder = labelHolder(world, found);
      if (holder === undefined) return notFound();
      for (const arg of args) {
        const name = arg.startsWith('labels[]=') ? arg.slice('labels[]='.length) : undefined;
        if (name !== undefined && !holder.labels.includes(name)) {
          holder.labels.push(name);
          world.events.push({
            number: Number(found[1]),
            event: 'labeled',
            label: { name },
            created_at: '2026-12-18T10:00:00Z',
          });
        }
      }
      return ok('[]');
    },
  },
  {
    method: 'DELETE',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)\/labels\/(.+)$/u,
    handle: (world, _args, found) => {
      const holder = labelHolder(world, found);
      const name = decodeURIComponent(found[2] ?? '');
      if (holder?.labels.includes(name) !== true) return notFound();
      holder.labels.splice(holder.labels.indexOf(name), 1);
      world.events.push({
        number: Number(found[1]),
        event: 'unlabeled',
        label: { name },
        created_at: '2026-12-18T10:00:00Z',
      });
      return ok('[]');
    },
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)\/comments\?/u,
    handle: (world, _args, found) =>
      ok(
        world.comments
          .filter((row) => row.issue === numberOf(found[1]))
          .map((row) => `${commentJSON(row.id, row.body)}\n`)
          .join(''),
      ),
  },
  {
    method: 'POST',
    pattern: /^repos\/octo\/repo\/issues\/(\d+)\/comments$/u,
    handle: (world, args, found) => {
      const issue = numberOf(found[1]);
      if (!world.issues.some((row) => row.number === issue)) return notFound();
      const id = nextNumber(world);
      world.comments.push({ id, issue, body: bodyOf(args) });
      return ok(JSON.stringify({ id, url: `${HOST_URL}/c/${String(id)}` }));
    },
  },
  {
    method: 'PATCH',
    pattern: /^repos\/octo\/repo\/issues\/comments\/(\d+)$/u,
    handle: (world, args, found) => {
      const comment = world.comments.find((row) => row.id === numberOf(found[1]));
      if (comment === undefined) return notFound();
      comment.body = bodyOf(args);
      return ok('{}');
    },
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/pulls\/(\d+)$/u,
    handle: (world, args, found) => {
      const pull = world.pulls.find((row) => row.number === numberOf(found[1]));
      if (pull === undefined) return notFound();
      return ok(args.includes('.head.sha') ? `${pull.sha}\n` : pullJSON(pull));
    },
  },
  {
    method: 'GET',
    pattern:
      /^repos\/octo\/repo\/(?:pulls\/\d+\/(?:reviews|comments|commits)|commits\/\w+\/(?:check-runs|status))\?/u,
    handle: () => ok(''),
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/pulls\?head=octo%3A([\w-]+)&state=all&per_page=100$/u,
    handle: (world, _args, found) =>
      ok(
        world.pulls
          .filter((row) => row.branch === found[1])
          .map(
            (row) =>
              `${JSON.stringify({
                number: row.number,
                state: 'OPEN',
                closedAt: null,
                mergedAt: null,
                headRepository: REPOSITORY,
              })}\n`,
          )
          .join(''),
      ),
  },
  {
    method: 'GET',
    pattern: /^repos\/octo\/repo\/actions\/runs\?/u,
    handle: () => ok(''),
  },
  {
    method: 'POST',
    pattern: /^repos\/octo\/repo\/git\/refs$/u,
    handle: (world, args) => {
      const ref = prefixed(args, 'ref=') ?? '';
      if (world.refs.includes(ref)) return refused('gh: Reference already exists (HTTP 422)');
      world.refs.push(ref);
      return ok('{}');
    },
  },
  {
    method: 'DELETE',
    pattern: /^repos\/octo\/repo\/git\/(refs\/.+)$/u,
    handle: (world, _args, found) => {
      const ref = found[1] ?? '';
      const at = world.refs.indexOf(ref);
      if (at < 0) return refused('gh: Reference does not exist (HTTP 422)');
      world.refs.splice(at, 1);
      return ok('');
    },
  },
];

function methodOf(args: readonly string[]): string {
  const given = valueAfter(args, '-X');
  if (given !== undefined) return given;
  return args.includes('-F') || args.includes('-f') ? 'POST' : 'GET';
}

function graphqlAnswer(world: World, args: readonly string[]): ExecOutput {
  if ((prefixed(args, 'query=') ?? '').startsWith('mutation')) return ok('{}');
  const pull = world.pulls.find((row) => row.number === numberOf(prefixed(args, 'n=')));
  if (pull === undefined) return ok('null\n');
  return ok(
    JSON.stringify({
      state: 'OPEN',
      headRefOid: pull.sha,
      mergeQueueEntry: null,
      timelineItems: { nodes: [] },
    }),
  );
}

function apiAnswer(world: World, args: readonly string[]): ExecOutput {
  if (args.includes('graphql')) return graphqlAnswer(world, args);
  if (args[1] === 'user') return ok('octo\n');
  const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
  const method = methodOf(args);
  for (const route of ROUTES) {
    const found = route.pattern.exec(path);
    if (route.method === method && found !== null) return route.handle(world, args, found);
  }
  return refused(`gh: unsupported api call ${args.join(' ')}`);
}

function issueAnswer(world: World, args: readonly string[]): ExecOutput {
  if (args[1] === 'create') {
    const number = nextNumber(world);
    const labels = (valueAfter(args, '--label') ?? '').split(',').filter((name) => name !== '');
    world.issues.push({
      id: 7000 + number,
      number,
      title: valueAfter(args, '--title') ?? '',
      body: bodyOf(args),
      labels,
      createdBy: 'octo',
    });
    return ok(`${HOST_URL}/issues/${String(number)}\n`);
  }
  const issue = world.issues.find((row) => row.number === numberOf(args[2]));
  if (issue === undefined) return notFound();
  const added = valueAfter(args, '--add-label');
  const removed = valueAfter(args, '--remove-label');
  if (added !== undefined && !issue.labels.includes(added)) {
    issue.labels.push(added);
    world.events.push({
      number: issue.number,
      event: 'labeled',
      label: { name: added },
      created_at: '2026-12-18T10:00:00Z',
    });
  }
  if (removed !== undefined) {
    issue.labels = issue.labels.filter((name) => name !== removed);
    world.events.push({
      number: issue.number,
      event: 'unlabeled',
      label: { name: removed },
      created_at: '2026-12-18T10:00:00Z',
    });
  }
  return ok('');
}

function listAnswer(world: World, args: readonly string[]): ExecOutput {
  const branch = valueAfter(args, '--head');
  const found = world.pulls.filter((row) => row.branch === branch);
  const first = found.at(0);
  return ok(first === undefined ? 'null\n' : `${String(first.number)}\n`);
}

function pullAnswer(world: World, args: readonly string[]): ExecOutput {
  if (args[1] === 'create') {
    const number = nextNumber(world);
    world.pulls.push({
      number,
      title: valueAfter(args, '--title') ?? '',
      body: bodyOf(args),
      draft: args.includes('--draft'),
      branch: valueAfter(args, '--head') ?? '',
      sha: SEED_SHA,
      labels: [],
    });
    return ok(`${HOST_URL}/pull/${String(number)}\n`);
  }
  if (args[1] === 'list') return listAnswer(world, args);
  const pull = world.pulls.find((row) => row.number === numberOf(args[2]));
  if (pull === undefined) return notFound();
  if (args[1] === 'ready') pull.draft = false;
  if (args[1] === 'view')
    return ok(JSON.stringify({ id: `PR_${String(pull.number)}`, headRefOid: pull.sha }));
  return ok('');
}

export function answerOf(world: World, args: readonly string[]): ExecOutput {
  if (args[0] === 'api') return apiAnswer(world, args);
  if (args[0] === 'issue') return issueAnswer(world, args);
  if (args[0] === 'pr') return pullAnswer(world, args);
  return refused(`gh: unsupported call ${args.join(' ')}`);
}
