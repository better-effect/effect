export {
  DEFAULT_REPOSITORY,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  LINE_PREFIX,
  parseOptions,
  run,
  SHOWN_LINKS,
  USAGE,
} from './dependencies-migration.ts';
export type { Options, Outcome, Ports } from './dependencies-migration.ts';
export { dependsOn, planLinks } from './migration.ts';
export type { Link, OpenIssue, Plan } from './migration.ts';
