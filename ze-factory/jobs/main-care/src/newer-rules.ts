import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { issueOfPull } from '@better-effect/tools-pick';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { attempt, DAY_MS } from '@better-effect/zf-model';
import type { BoardPull, TrackerComment, PullSnapshot } from '@better-effect/zf-model';
import { ruleId } from './failed-run.ts';
import type { LintRulesOption } from './options.ts';
import { optionsOf } from './options.ts';
import { SHA } from './outside-cause.ts';
import type { SeenRuns } from './requeue.ts';

function enabled(level: unknown): boolean {
  return level === 1 || level === 2 || level === 'warn' || level === 'error' || level === 'deny';
}
function collect(rules: unknown, ids: Set<string>): boolean {
  if (rules === undefined) return true;
  if (!isRecord(rules)) return false;
  for (const [id, value] of Object.entries(rules)) {
    const level: unknown = Array.isArray(value) ? value[0] : value;
    if (level === 'off' || level === 0 || level === 'allow') continue;
    if (!enabled(level)) return false;
    if (ruleId(id)) ids.add(id);
  }
  return true;
}
function rulesOf(text: string | undefined): ReadonlySet<string> | undefined {
  if (text === undefined) return undefined;
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const ids = new Set<string>();
  if (!collect(parsed.value['rules'], ids)) return undefined;
  return withOverrides(
    parsed.value['overrides'] === undefined ? [] : parsed.value['overrides'],
    ids,
  );
}
function withOverrides(overrides: unknown, ids: Set<string>): ReadonlySet<string> | undefined {
  if (!Array.isArray(overrides)) return undefined;
  for (const row of overrides) if (!isRecord(row) || !collect(row['rules'], ids)) return undefined;
  return ids.size > 0 ? ids : undefined;
}
interface Scan {
  readonly main: string;
  readonly seen: SeenRuns;
  readonly rules: LintRulesOption;
}
function sourcesOf(rules: LintRulesOption, id: string): readonly string[] {
  return Object.entries(rules.sources).flatMap(([prefix, paths]) =>
    id.startsWith(prefix) && id.length > prefix.length
      ? paths.map((path) => path.replaceAll('{rule}', id.slice(prefix.length)))
      : [],
  );
}
function failures(seen: SeenRuns, pr: number, now: number): ReadonlySet<string> {
  const others = seen.runs.filter(
    (run) => run.state === 'failed' && run.pull !== pr && Date.parse(run.startedAt) >= now - DAY_MS,
  );
  return new Set(others.flatMap((run) => seen.notes.get(run.id)?.rules ?? []));
}
interface Comparison extends Scan {
  readonly fork: string;
  readonly pr: number;
}
function newerRulesOf(
  ports: JobPassPorts,
  { main, fork, seen, pr, rules }: Comparison,
): Op<readonly string[] | undefined, JobFault> {
  return op<{ errors: JobFault }>('main-care-newer')(async (ctx) => {
    const current = rulesOf(await ctx.use(ports.git.showFile(main, rules.list)));
    const prior = rulesOf(await ctx.use(ports.git.showFile(fork, rules.list)));
    if (!current || !prior) return undefined;
    const newer = new Set([...current].filter((id) => !prior.has(id)));
    for (const id of failures(seen, pr, ports.clock.now())) {
      if (!current.has(id) || newer.has(id)) continue;
      const paths = sourcesOf(rules, id);
      if (paths.length > 0 && (await ctx.use(ports.git.changedFiles(fork, main, paths))).length > 0)
        newer.add(id);
    }
    return [...newer].toSorted();
  });
}
const HEADER = Object.freeze(
  /^This branch is behind lint rules of main at its head [0-9a-f]{40}\.$/u,
);
const header = (head: string) => `This branch is behind lint rules of main at its head ${head}.`;
function previouslyNamed(
  comments: readonly TrackerComment[],
  head: string,
): ReadonlySet<string> | undefined {
  const names = new Set<string>();
  for (const c of comments) {
    if (!c.trusted) continue;
    const [first = '', second = ''] = c.body.split(/\r?\n/u, 2);
    if (first === header(head)) return undefined;
    if (!HEADER.test(first) || !/^Newer on main: `[^`]+`(?:, `[^`]+`)*\.$/u.test(second)) continue;
    for (const match of second.matchAll(/`([^`]+)`/gu)) names.add(match[1] ?? '');
  }
  return names;
}
type Result = 'sent' | 'skip' | 'lost';
function post(
  ports: JobPassPorts,
  pull: BoardPull,
  newer: readonly string[],
  pass: JobPass,
): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-lint-post')(async (ctx): Promise<Result> => {
    const { number, headSha } = pull;
    const prior = previouslyNamed(await ctx.use(ports.tracker.comments(number)), headSha);
    if (!prior) return 'skip';
    const names = newer.filter((id) => !prior.has(id));
    if (names.length === 0) return 'skip';
    const fresh = await ctx.use(ports.tracker.pull(number));
    if (!stillCurrent(fresh, pull, ports.setup.repository) || !pass.mayGoOn()) return 'skip';
    const answer = await ctx.use(
      sayOnce(ports, {
        item: number,
        firstLine: header(headSha),
        lines: (comments) => {
          const reported = previouslyNamed(comments, headSha);
          if (!reported || !pass.mayGoOn()) return undefined;
          const remaining = names.filter((id) => !reported.has(id)).map((id) => `\`${id}\``);
          if (remaining.length === 0) return undefined;
          return [
            `Newer on main: ${remaining.join(', ')}.`,
            'The merge queue lints the branch with the rules of main. A file that breaks one of them can fail the group.',
            'A merge of main into the branch, and a run of its lint checks, show it before the queue does.',
            'This comment comes once for a head, also when main gets more rules. It asks for no answer.',
          ];
        },
      }),
    );
    return answer === 'said' ? 'sent' : 'skip';
  });
}
function stillCurrent(fresh: PullSnapshot, pull: BoardPull, repository: string): boolean {
  return (
    fresh.state === 'open' &&
    !fresh.draft &&
    fresh.trusted &&
    fresh.headSha === pull.headSha &&
    fresh.baseBranch === 'main' &&
    fresh.headRepository.toLowerCase() === repository.toLowerCase() &&
    issueOfPull({ ...pull, body: fresh.body, branch: fresh.branch }) === issueOfPull(pull)
  );
}
function hasLocalHead(git: JobPassPorts['git'], head: string): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('main-care-lint-head')(
    async (ctx) => SHA.test(head) && (await ctx.use(git.revParse(head))) === head,
  );
}
function inspect(
  ports: JobPassPorts,
  pull: BoardPull,
  scan: Scan,
  pass: JobPass,
): Op<Result, JobFault> {
  return op<{ errors: JobFault }>('main-care-lint-look')(async (ctx): Promise<Result> => {
    const { git, setup } = ports;
    const { main } = scan;
    const { headSha: head } = pull;
    if (!(await ctx.use(hasLocalHead(git, head)))) return 'skip';
    const n = await ctx.use(git.countCommits(setup.mainClone, `${head}..${main}`));
    if (n === 0) return 'skip';
    if (!Number.isSafeInteger(n) || n < 0) return 'lost';
    const proof = await ctx.use(
      git.countCommits(setup.mainClone, `${head}..${main}~${String(n - 1)}`),
    );
    if (proof !== 1) return 'lost';
    const newer = await ctx.use(
      newerRulesOf(ports, { ...scan, pr: pull.number, fork: `${main}~${String(n)}` }),
    );
    if (newer === undefined) return 'lost';
    if (newer.length === 0 || !pass.mayGoOn()) return 'skip';
    const diff = await ctx.use(git.diff(setup.mainClone, `${main}...${head}`, true));
    if (!diff.split('\n').some((path) => path.endsWith('.ts'))) return 'skip';
    return ctx.use(post(ports, pull, newer, pass));
  });
}
function freshMain(ports: JobPassPorts): Op<string | undefined, JobFault> {
  return op<{ errors: JobFault }>('main-care-lint-main')(async (ctx) => {
    await ctx.use(ports.git.fetch());
    return ctx.use(ports.git.revParse('origin/main'));
  });
}
function announce(
  ports: JobPassPorts,
  pass: JobPass,
  scan: Scan,
  pulls: readonly BoardPull[],
): Op<readonly string[], JobFault> {
  return op<{ errors: JobFault }>('main-care-lint-announce')(async (ctx) => {
    let sent = 0;
    let lost = 0;
    for (const pull of pulls) {
      if (!pass.mayGoOn()) break;
      const result = await ctx.use(attempt(inspect(ports, pull, scan, pass)));
      if (result.kind !== 'ok' || result.value === 'lost') lost++;
      else if (result.value === 'sent') sent++;
    }
    return [
      ...(sent > 0 ? [`named newer lint rules on ${String(sent)} pull requests`] : []),
      ...(lost > 0 ? [`${String(lost)} not read for newer lint rules`] : []),
    ];
  });
}
export function sayNewerRules(
  ports: JobPassPorts,
  { pass, seen }: { readonly pass: JobPass; readonly seen: SeenRuns },
): Op<readonly string[], JobFault> {
  return op<{ errors: JobFault }>('main-care-lint')(async (ctx) => {
    if (!pass.mayGoOn()) return [];
    const { board } = await ctx.use(ports.board(ports.clock.now()));
    const merge = new Set(
      board.issues.filter((i) => i.labels.includes('stage:merge')).map((i) => i.number),
    );
    const pulls = board.pulls.filter(
      (p) => p.trusted && p.sameRepository && !p.draft && merge.has(issueOfPull(p) ?? 0),
    );
    if (pulls.length === 0) return [];
    const rules = optionsOf(ports.setup.options).lintRules;
    if (!rules) return ['no jobOptions.main-care.lintRules'];
    const main = await ctx.use(attempt(freshMain(ports)));
    if (main.kind !== 'ok' || main.value === undefined || !SHA.test(main.value))
      return ['newer lint rules not read: no fresh main'];
    return ctx.use(announce(ports, pass, { main: main.value, seen, rules }, pulls));
  });
}
