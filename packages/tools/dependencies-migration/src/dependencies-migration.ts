import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { planLinks } from './migration.ts';
import type { Link } from './migration.ts';
import { addLink, existingBlockers, issueId, openIssues } from './tracker.ts';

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

function linkText(link: Link): string {
  return `#${String(link.issue)} blocked by #${String(link.blocker)}`;
}

function apply(repository: string, links: readonly Link[]): readonly string[] {
  const ids = new Map<number, string>();
  const failed: string[] = [];
  let created = 0;
  for (const link of links) {
    const known = ids.get(link.blocker);
    const id = known === undefined ? issueId(repository, link.blocker) : undefined;
    if (id !== undefined && id.kind !== 'ok') {
      failed.push(`${linkText(link)}: ${errorMessage(causeOf(id))}`);
      continue;
    }
    const value = known ?? (id?.kind === 'ok' ? id.value : '');
    ids.set(link.blocker, value);
    const added = addLink(repository, link, value);
    if (added.kind === 'ok') created += 1;
    else failed.push(`${linkText(link)}: ${errorMessage(causeOf(added))}`);
  }
  return [
    `${LINE_PREFIX} created ${String(created)}, failed ${String(failed.length)}`,
    ...failed.map((line) => `  ${line}`),
  ];
}

export function run(args: readonly string[]): Outcome {
  const options = parseOptions(args);
  if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
  const issues = openIssues(options.repository);
  if (issues.kind !== 'ok')
    return { code: EXIT_FAILURE, lines: [`${LINE_PREFIX} ${errorMessage(causeOf(issues))}`] };
  const plan = planLinks(issues.value, (issue) => existingBlockers(options.repository, issue));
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
  const result = apply(options.repository, plan.links);
  const failed = result.length > 1;
  return { code: failed ? EXIT_FAILURE : EXIT_PASS, lines: [...head, ...result] };
}

export function main(args: readonly string[]): number {
  const outcome = run(args);
  const print = outcome.code === EXIT_PASS ? console.log : console.error;
  print(outcome.lines.join('\n'));
  return outcome.code;
}
