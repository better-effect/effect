import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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
  /\.feature\.md$/,
  /^tools\/lint-fixtures\//,
];

export function isFrozenPath(filePath: string): boolean {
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

function walk(root: string, dir: string, out: string[]): void {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      walk(root, relative, out);
    } else if (entry.name.endsWith('.feature.md')) {
      out.push(relative);
    }
  }
}

export function hashFeatureFiles(cwd: string): Readonly<Record<string, string>> {
  const base = path.join(cwd, 'ai-plans', 'bdd');
  if (!existsSync(base)) {
    return {};
  }
  const found: string[] = [];
  walk(base, '', found);
  const result: Record<string, string> = {};
  for (const relative of found.sort()) {
    const hash = createHash('sha256')
      .update(readFileSync(path.join(base, relative)))
      .digest('hex');
    result[`ai-plans/bdd/${relative}`] = hash;
  }
  return result;
}

export function compareManifest(
  recorded: Readonly<Record<string, string>>,
  current: Readonly<Record<string, string>>,
): readonly string[] {
  const keys = new Set([...Object.keys(recorded), ...Object.keys(current)]);
  return [...keys].filter((key) => recorded[key] !== current[key]).sort();
}

const USAGE = 'usage: check-tests-frozen <red-sha> [--committed] [--record]';

function parseManifest(file: string): Readonly<Record<string, string>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const files =
    typeof parsed === 'object' && parsed !== null && 'files' in parsed ? parsed.files : undefined;
  const result: Record<string, string> = {};
  if (typeof files === 'object' && files !== null) {
    for (const [key, value] of Object.entries(files)) {
      if (typeof value === 'string') {
        result[key] = value;
      }
    }
  }
  return result;
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  return Promise.resolve(run(args, cwd));
}

function run(args: readonly string[], cwd: string): number {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const positional = args.filter((arg) => !arg.startsWith('--'));
  const committed = flags.includes('--committed');
  const record = flags.includes('--record');
  const sha = positional[0];
  if (sha === undefined || flags.some((flag) => flag !== '--committed' && flag !== '--record')) {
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
  const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  const manifestPath = path.join(root, 'ai-plans', '.frozen', `${full}.json`);
  const current = hashFeatureFiles(root);

  if (record) {
    mkdirSync(path.dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify({ sha: full, files: current }, null, 2)}\n`);
    console.log(`recorded ${String(Object.keys(current).length)} feature files`);
    return 0;
  }

  const violations = new Set(listChangedPaths({ cwd, sha: full, committed }).filter(isFrozenPath));
  if (existsSync(manifestPath)) {
    for (const file of compareManifest(parseManifest(manifestPath), current)) {
      violations.add(file);
    }
  } else {
    console.warn(`warning: no BDD manifest for ${short}; git-ignored feature files not checked`);
  }
  if (violations.size > 0) {
    console.error(`frozen paths changed since ${short}:`);
    for (const file of [...violations].sort()) {
      console.error(file);
    }
    return 1;
  }
  console.log(`frozen paths unchanged since ${short}`);
  return 0;
}

export function isEntryPoint(
  file: string,
  entry: string | undefined,
  execArgv: readonly string[],
): boolean {
  throw new Error(`not implemented: ${file} ${String(entry)} ${String(execArgv.length)}`);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
