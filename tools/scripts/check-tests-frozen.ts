import { execFileSync } from 'node:child_process';
import { argv } from 'node:process';

/**
 * Path patterns (POSIX separators) that are frozen once the RED commit exists. The package folder
 * `packages/test/` holds `@better-effect/test` and is not a test folder, so its source stays
 * writable; a `test/` folder inside it is frozen (owner decision Q49).
 */
export const FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(fixtures|fixture|__snapshots__)\//,
  /(^|\/)(?<!^packages\/)test\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//,
];

export const LEGACY_FEATURE_FILES: RegExp = /^ai-plans\/bdd\/.+\.feature\.md$/u;

export function isFrozenPath(filePath: string): boolean {
  if (LEGACY_FEATURE_FILES.test(filePath)) {
    return false;
  }
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function lines(output: string): readonly string[] {
  return output.split('\n').filter((line) => line.length > 0);
}

export function listChangedPaths(options: {
  readonly cwd: string;
  readonly sha: string;
  readonly committed: boolean;
}): readonly string[] {
  const { cwd, sha, committed } = options;
  const changed = lines(
    git(
      cwd,
      committed
        ? ['diff', '--name-only', '--no-renames', sha, 'HEAD']
        : ['diff', '--name-only', '--no-renames', sha],
    ),
  );
  const untracked = committed
    ? []
    : lines(git(cwd, ['ls-files', '--others', '--exclude-standard']));
  return [...new Set([...changed, ...untracked])].sort();
}

const USAGE = 'usage: check-tests-frozen <red-sha> [--committed]';

export function main(args: readonly string[], cwd: string): Promise<number> {
  return Promise.resolve(run(args, cwd));
}

function run(args: readonly string[], cwd: string): number {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const positional = args.filter((arg) => !arg.startsWith('--'));
  const committed = flags.includes('--committed');
  const sha = positional[0];
  if (sha === undefined || flags.some((flag) => flag !== '--committed')) {
    console.error(USAGE);
    return 2;
  }
  try {
    git(cwd, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    console.error('not a git repository');
    return 2;
  }
  let full: string;
  try {
    full = git(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]).trim();
  } catch {
    console.error(`unknown commit ${sha}`);
    return 2;
  }
  const short = full.slice(0, 7);
  const violations = listChangedPaths({ cwd, sha: full, committed }).filter(isFrozenPath);
  if (violations.length > 0) {
    console.error(`frozen paths changed since ${short}:`);
    for (const file of violations) {
      console.error(file);
    }
    return 1;
  }
  console.log(`frozen paths unchanged since ${short}`);
  return 0;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
