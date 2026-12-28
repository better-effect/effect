import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhFailure } from '@better-effect/tools-pick';
import { dependsOn, planLinks } from './migration.ts';
import type { Link } from './migration.ts';
import { addLink, TRACKER } from './tracker.ts';
import type { Tracker } from './tracker.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'dependencies-migration:';
export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const SHOWN_LINKS = 20;
export const USAGE = 'usage: dependencies-migration [--dry-run] [--repo <owner/name>]';

export interface Options {
  readonly dryRun: boolean;
  readonly repository: string;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export function parseOptions(args: readonly string[]): Options | undefined {
  let dryRun = false;
  let repository = DEFAULT_REPOSITORY;
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (name === '--dry-run') dryRun = true;
    else if (name === '--repo' && args[index + 1] !== undefined) {
      repository = args[index + 1] ?? DEFAULT_REPOSITORY;
      index += 1;
    } else return undefined;
  }
  return { dryRun, repository };
}

type Step<A> = { readonly value: A } | { readonly message: string };

function linkText(link: Link): string {
  return `#${String(link.issue)} blocked by #${String(link.blocker)}`;
}

function stepOf<A>(source: Op<A, GhFailure>): Op<Step<A>> {
  return op('step')(async (ctx) => {
    const done = await ctx.use(settle(source));
    if (done.kind === 'ok') return { value: done.value };
    return done.kind === 'failure' ? { message: done.error.message } : panic(causeOf(done));
  });
}

function apply(
  tracker: Tracker,
  repository: string,
  links: readonly Link[],
): Op<readonly string[]> {
  return op('apply-links')(async (ctx) => {
    const ids = new Map<number, string>();
    const failed: string[] = [];
    let created = 0;
    for (const link of links) {
      let id = ids.get(link.blocker);
      if (id === undefined) {
        const found = await ctx.use(stepOf(tracker.issueNodeOf(repository, link.blocker)));
        if ('message' in found) {
          failed.push(`${linkText(link)}: ${found.message}`);
          continue;
        }
        id = found.value;
      }
      ids.set(link.blocker, id);
      const added = await ctx.use(stepOf(addLink(tracker, repository, link, id)));
      if ('message' in added) failed.push(`${linkText(link)}: ${added.message}`);
      else created += 1;
    }
    return [
      `${LINE_PREFIX} created ${String(created)}, failed ${String(failed.length)}`,
      ...failed.map((line) => `  ${line}`),
    ];
  });
}

export function migrateDependencies(
  args: readonly string[],
  tracker: Tracker = TRACKER,
): Op<Outcome> {
  return op('migrate-dependencies')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
    const issues = await ctx.use(stepOf(tracker.openIssues(options.repository)));
    if ('message' in issues) {
      return { code: EXIT_FAILURE, lines: [`${LINE_PREFIX} ${issues.message}`] };
    }
    const blockers = new Map<number, ReadonlySet<number>>();
    for (const issue of issues.value) {
      if (dependsOn(issue.body).every((number) => number === issue.number)) continue;
      blockers.set(
        issue.number,
        await ctx.use(tracker.existingBlockers(options.repository, issue.number)),
      );
    }
    const plan = planLinks(issues.value, (issue) => blockers.get(issue) ?? new Set());
    const head = [
      `${LINE_PREFIX} open issues ${String(issues.value.length)}, with a Depends on line ${String(plan.issuesWithLines)}`,
      `${LINE_PREFIX} links already on GitHub ${String(plan.existing)}, links to add ${String(plan.links.length)}`,
    ];
    if (options.dryRun) {
      return {
        code: EXIT_PASS,
        lines: [...head, ...plan.links.slice(0, SHOWN_LINKS).map((link) => `  ${linkText(link)}`)],
      };
    }
    const result = await ctx.use(apply(tracker, options.repository, plan.links));
    const failed = result.length > 1;
    return { code: failed ? EXIT_FAILURE : EXIT_PASS, lines: [...head, ...result] };
  });
}
