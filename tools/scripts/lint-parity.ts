import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The three lint hosts that must agree. */
export type HostName = 'rslint' | 'eslint' | 'oxlint';

/** `lint` only reports; `fix` runs the host's `--fix` and rewrites the files in place. */
export type RunMode = 'lint' | 'fix';

/** Name of a fixture project: one per preset under test. */
export type FixtureName = 'migrate' | 'recommended';

/** One normalised finding, comparable across hosts. */
export interface ParityFinding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
}

/** One finding that not every host reported. */
export interface ParityDifference {
  readonly finding: ParityFinding;
  readonly presentIn: readonly HostName[];
  readonly missingIn: readonly HostName[];
}

/** Result of comparing the findings of the hosts. */
export interface ParityReport {
  readonly identical: boolean;
  readonly differences: readonly ParityDifference[];
}

/** File contents of a tree keyed by path relative to its root. */
export type FileTree = Readonly<Record<string, string>>;

/** Every host, in report order. */
export const HOSTS: readonly HostName[] = ['rslint', 'eslint', 'oxlint'];

/** Folder of the fixture projects (`<name>/src` sources, `<name>/expected` fixed tree). */
export const FIXTURE_ROOT: string = path.resolve(import.meta.dirname, '../fixtures/lint-parity');

/** Allow-list of documented host differences (typed-only rules, borrowed wildcard rule ids). */
export const ALLOW_LIST_FILE: string = path.resolve(import.meta.dirname, 'lint-parity-allow.json');

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const REPO_NODE_MODULES = path.join(REPO_ROOT, 'node_modules');
const LINT_ENTRY = path.join(REPO_ROOT, 'packages/lint/src/index.ts');
const OXLINT_PRESET_DIR = path.join(REPO_ROOT, 'packages/lint/presets/oxlint');
const PLUGIN_PREFIX = '@better-effect';
const PRESET_OF: Readonly<Record<FixtureName, string>> = {
  migrate: 'migrate-from-effect',
  recommended: 'recommended',
};
const MAX_OUTPUT = 64 * 1024 * 1024;
const MAX_FIX_PASSES = 5;

/** Path of a host's executable under `nodeModulesRoot`; throws a message naming the host when it is not installed. */
export function resolveHostBin(host: HostName, nodeModulesRoot: string): string {
  const bin = path.join(nodeModulesRoot, '.bin', host);
  if (!existsSync(bin)) {
    throw new Error(`lint host "${host}" is not installed: ${bin} is missing (run pnpm install)`);
  }
  return bin;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as readonly unknown[]) : [];
}

function toPosix(file: string): string {
  return file.split(path.sep).join('/');
}

async function oxlintRules(fixture: FixtureName): Promise<Readonly<Record<string, unknown>>> {
  const text = await readFile(path.join(OXLINT_PRESET_DIR, `${PRESET_OF[fixture]}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed['rules'])) {
    throw new Error(`oxlint preset ${PRESET_OF[fixture]} has no rules`);
  }
  return parsed['rules'];
}

function hostConfig(
  host: HostName,
  fixture: FixtureName,
  rules: unknown,
): readonly [string, string] {
  const entry = JSON.stringify(pathToFileURL(LINT_ENTRY).href);
  const preset = JSON.stringify(PRESET_OF[fixture]);
  const prefix = JSON.stringify(PLUGIN_PREFIX);
  if (host === 'oxlint') {
    const config = {
      plugins: [],
      categories: { correctness: 'off' },
      jsPlugins: [{ name: PLUGIN_PREFIX, specifier: LINT_ENTRY }],
      rules,
    };
    return ['.oxlintrc.json', `${JSON.stringify(config, null, 2)}\n`];
  }
  if (host === 'eslint') {
    const parser = JSON.stringify(
      pathToFileURL(
        createRequire(path.join(REPO_ROOT, 'package.json')).resolve('typescript-eslint'),
      ).href,
    );
    return [
      'eslint.config.mjs',
      `import tseslint from ${parser};
import plugin from ${entry};

export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { [${prefix}]: plugin },
    rules: plugin.configs[${preset}][0].rules,
  },
];
`,
    ];
  }
  return [
    'rslint.config.mjs',
    `import plugin from ${entry};

export default [
  {
    files: ['**/*.ts'],
    plugins: { [${prefix}]: plugin },
    rules: plugin.configs[${preset}][0].rules,
  },
];
`,
  ];
}

/** Copies the fixture sources into `destDir`, writes the host's config for the fixture's preset, returns the project folder. */
export async function prepareHostProject(
  host: HostName,
  fixture: FixtureName,
  destDir: string,
): Promise<string> {
  resolveHostBin(host, REPO_NODE_MODULES);
  await mkdir(destDir, { recursive: true });
  await cp(path.join(FIXTURE_ROOT, fixture, 'src'), path.join(destDir, 'src'), { recursive: true });
  const [fileName, text] = hostConfig(host, fixture, await oxlintRules(fixture));
  await writeFile(path.join(destDir, fileName), text);
  return destDir;
}

interface Run {
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs a CLI and keeps its output even when it exits non-zero (a host exits 1 when it has findings). */
async function execute(bin: string, args: readonly string[], cwd: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      [...args],
      { cwd, maxBuffer: MAX_OUTPUT, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error !== null && typeof error.code === 'string') {
          reject(new Error(`could not run ${bin}: ${error.message}`));
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
}

function numberOf(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function relativeFile(cwd: string, file: string): string {
  return toPosix(
    path.isAbsolute(file) ? path.relative(realpathSync(cwd), realpathSync(file)) : file,
  );
}

function parseRslint(stdout: string, cwd: string): readonly ParityFinding[] {
  const out: ParityFinding[] = [];
  for (const line of stdout.split('\n')) {
    if (!line.startsWith('{')) continue;
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || !isRecord(entry['range'])) continue;
    const start = entry['range']['start'];
    if (!isRecord(start)) continue;
    out.push({
      rule: stringOf(entry['ruleName']),
      file: relativeFile(cwd, stringOf(entry['filePath'])),
      line: numberOf(start['line']),
      col: numberOf(start['column']),
    });
  }
  return out;
}

function parseEslint(stdout: string, cwd: string): readonly ParityFinding[] {
  const out: ParityFinding[] = [];
  for (const file of asArray(JSON.parse(stdout))) {
    if (!isRecord(file)) continue;
    for (const message of asArray(file['messages'])) {
      if (!isRecord(message)) continue;
      out.push({
        rule: stringOf(message['ruleId']) || 'fatal',
        file: relativeFile(cwd, stringOf(file['filePath'])),
        line: numberOf(message['line']),
        col: numberOf(message['column']),
      });
    }
  }
  return out;
}

function oxlintRuleId(code: string): string {
  const match = /^(.*)\((.*)\)$/.exec(code);
  if (match === null) return code;
  // Core rules (`eslint(no-empty)`) carry no plugin namespace in the other hosts.
  return match[1] === 'eslint' ? String(match[2]) : `${String(match[1])}/${String(match[2])}`;
}

function parseOxlint(stdout: string, cwd: string): readonly ParityFinding[] {
  const parsed: unknown = JSON.parse(stdout);
  const out: ParityFinding[] = [];
  for (const diagnostic of asArray(isRecord(parsed) ? parsed['diagnostics'] : [])) {
    if (!isRecord(diagnostic)) continue;
    const label = asArray(diagnostic['labels']).find(isRecord);
    const span = isRecord(label) ? label['span'] : undefined;
    out.push({
      rule: oxlintRuleId(stringOf(diagnostic['code'])),
      file: relativeFile(cwd, stringOf(diagnostic['filename'])),
      line: isRecord(span) ? numberOf(span['line']) : 0,
      col: isRecord(span) ? numberOf(span['column']) : 0,
    });
  }
  return out;
}

const CLI: Readonly<
  Record<
    HostName,
    {
      readonly lint: readonly string[];
      readonly fix: readonly string[];
      readonly parse: (stdout: string, cwd: string) => readonly ParityFinding[];
    }
  >
> = {
  rslint: {
    lint: ['--format', 'jsonline'],
    fix: ['--format', 'jsonline', '--fix'],
    parse: parseRslint,
  },
  eslint: { lint: ['-f', 'json', 'src'], fix: ['-f', 'json', '--fix', 'src'], parse: parseEslint },
  oxlint: {
    lint: ['--format', 'json', 'src'],
    fix: ['--format', 'json', '--fix', 'src'],
    parse: parseOxlint,
  },
};

function sortFindings(findings: readonly ParityFinding[]): readonly ParityFinding[] {
  const seen = new Map<string, ParityFinding>();
  for (const finding of findings) seen.set(findingKey(finding), finding);
  return [...seen.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([, finding]) => finding);
}

function findingKey(finding: ParityFinding): string {
  return `${finding.file}\u0000${String(finding.line).padStart(6, '0')}:${String(finding.col).padStart(6, '0')}\u0000${finding.rule}`;
}

async function treeText(cwd: string): Promise<string> {
  return JSON.stringify(await readTree(path.join(cwd, 'src')));
}

/** Runs the real CLI of a host in `cwd` and returns its normalised findings (after the fix in `fix` mode). */
export async function runHost(
  host: HostName,
  cwd: string,
  mode: RunMode,
): Promise<readonly ParityFinding[]> {
  const bin = resolveHostBin(host, REPO_NODE_MODULES);
  const cli = CLI[host];
  const once = async (): Promise<readonly ParityFinding[]> => {
    const { stdout } = await execute(bin, mode === 'fix' ? cli.fix : cli.lint, cwd);
    return sortFindings(cli.parse(stdout, cwd));
  };
  if (mode === 'lint') return once();
  // A host may apply only the first round of fixes (rslint, oxlint); repeat until the tree is stable.
  let findings = await once();
  for (let pass = 1; pass < MAX_FIX_PASSES; pass++) {
    const before = await treeText(cwd);
    findings = await once();
    if ((await treeText(cwd)) === before) break;
  }
  return findings;
}

/** Compares the findings of every host; order of findings does not matter. */
export function compareHosts(
  results: Readonly<Record<HostName, readonly ParityFinding[]>>,
): ParityReport {
  const seen = new Map<string, { finding: ParityFinding; hosts: Set<HostName> }>();
  for (const host of HOSTS) {
    for (const finding of results[host]) {
      const key = findingKey(finding);
      const known = seen.get(key);
      if (known === undefined) seen.set(key, { finding, hosts: new Set([host]) });
      else known.hosts.add(host);
    }
  }
  const differences: ParityDifference[] = [];
  for (const [, { finding, hosts }] of [...seen.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (hosts.size === HOSTS.length) continue;
    differences.push({
      finding,
      presentIn: HOSTS.filter((host) => hosts.has(host)),
      missingIn: HOSTS.filter((host) => !hosts.has(host)),
    });
  }
  return { identical: differences.length === 0, differences };
}

/** Shape of `lint-parity-allow.json`. */
export interface AllowList {
  readonly typedOnly: {
    readonly note: string;
    readonly absentIn: readonly HostName[];
    readonly rules: readonly string[];
  };
  readonly hostSpecificIds: readonly { readonly rule: string; readonly note: string }[];
}

/** Drops the differences the allow-list documents: a typed-only rule missing from a host that cannot run it. */
export function applyAllowList(report: ParityReport, allow: AllowList): ParityReport {
  const differences = report.differences.filter(
    (difference) =>
      !(
        allow.typedOnly.rules.includes(difference.finding.rule) &&
        difference.missingIn.every((host) => allow.typedOnly.absentIn.includes(host))
      ),
  );
  return { identical: differences.length === 0, differences };
}

async function walk(root: string, dir: string, tree: Record<string, string>): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(root, full, tree);
    else tree[toPosix(path.relative(root, full))] = await readFile(full, 'utf8');
  }
}

/** Reads every file under `dir` (recursively) into a tree keyed by relative path with `/` separators. */
export async function readTree(dir: string): Promise<FileTree> {
  const tree: Record<string, string> = {};
  await walk(dir, dir, tree);
  return tree;
}
