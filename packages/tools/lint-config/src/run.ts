import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repoLint } from './repo-lint.ts';
import type { LintConfig } from './repo-lint.ts';

export const USAGE =
  'usage: lint-config --root <folder> --config <module exporting LINT_CONFIG> --out <file>';
export const CONFIG_EXPORT = 'LINT_CONFIG';

export const EXIT_OK = 0;
const EXIT_USAGE = 2;
const FLAGS: readonly string[] = Object.freeze(['--root', '--config', '--out']);

export interface GenerateArgs {
  readonly root: string;
  readonly config: string;
  readonly out: string;
}

export function argsOf(args: readonly string[]): GenerateArgs | undefined {
  const values = new Map<string, string>();
  for (let at = 0; at < args.length; at += 2) {
    const flag = args[at];
    const value = args[at + 1];
    if (flag === undefined || value === undefined || !FLAGS.includes(flag)) return undefined;
    values.set(flag, value);
  }
  const root = values.get('--root');
  const config = values.get('--config');
  const out = values.get('--out');
  if (root === undefined || config === undefined || out === undefined) return undefined;
  return { root, config, out };
}

function isLintConfig(value: unknown): value is LintConfig {
  if (typeof value !== 'object' || value === null) return false;
  return ['scopeNames', 'staticScopes', 'discovery', 'ruleSettings', 'oxlint'].every(
    (key) => key in value,
  );
}

export async function configAt(file: string): Promise<LintConfig | undefined> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const found: unknown = Reflect.get(Object(loaded), CONFIG_EXPORT);
  return isLintConfig(found) ? found : undefined;
}

export async function run(args: readonly string[], cwd: string): Promise<number> {
  const parsed = argsOf(args);
  if (parsed === undefined) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const config = await configAt(path.resolve(cwd, parsed.config));
  if (config === undefined) {
    console.error(`lint-config: ${parsed.config} exports no ${CONFIG_EXPORT}`);
    return EXIT_USAGE;
  }
  const root = path.resolve(cwd, parsed.root);
  writeFileSync(path.resolve(cwd, parsed.out), repoLint(root, config).renderOxlintrc());
  return EXIT_OK;
}
