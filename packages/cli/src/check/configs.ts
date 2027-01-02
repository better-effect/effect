import { join } from 'node:path';
import { causeOf, panic, run } from '@better-effect/core';
import { parseConfigFileTextToJson } from 'typescript';
import type { Ports } from '../ports.ts';
import { isLintFile } from '../project.ts';
import type { CheckFinding } from '../types.ts';
import { isEffectPackage } from './package-json.ts';
import { reachableText } from './unreadable-links.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

const TEXT_CONFIGS = Object.freeze(
  /^((rslib|rsbuild|rspack|rstest|vite|vitest|webpack|rollup|tsup|esbuild|eslint|oxlint|rslint|jest|babel)\.config\.[cm]?[jt]s|\.eslintrc(\.(json|js|cjs|ya?ml))?|\.oxlintrc\.json|rslint\.json|(vitest|rstest|jest)\.setup\.[cm]?[jt]s|setupTests\.[jt]sx?)$/,
);

const TSCONFIGS = Object.freeze(/^(tsconfig(\..+)?|jsconfig)\.json$/);

export const SETUP_PATHS: readonly string[] = Object.freeze([
  'test/setup.ts',
  'tests/setup.ts',
  'test/setup.mts',
  'tests/setup.mts',
]);

const EFFECT_LITERAL = Object.freeze(/(['"`])(effect(?:\/[^'"`]*)?|@effect\/[^'"`]*)\1/);

function textFindings(file: string, text: string): readonly CheckFinding[] {
  const found: CheckFinding[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const match = EFFECT_LITERAL.exec(line);
    if (match === null) continue;
    found.push({
      rule: 'CK-04',
      file,
      line: index + 1,
      message: `\`${match[2] ?? 'effect'}\` is still referenced here (externals, aliases, plugins or setup); remove the reference.`,
    });
  }
  return found;
}

function lineOf(text: string, needle: string): number | undefined {
  const index = text.split(/\r?\n/).findIndex((line) => line.includes(`"${needle}"`));
  return index < 0 ? undefined : index + 1;
}

interface ConfigName {
  what: string;
  name: string;
}

const EFFECT_PATH_TARGET = Object.freeze(/(^|\/)(@effect\/|effect(\/|$))/);

function pathNames(paths: unknown): readonly ConfigName[] {
  if (!isRecord(paths)) return [];
  const names: ConfigName[] = [];
  for (const [alias, targets] of Object.entries(paths)) {
    if (isEffectPackage(alias.replace(/\/\*$/, ''))) names.push({ what: 'paths', name: alias });
    for (const target of isArray(targets) ? targets : []) {
      if (typeof target === 'string' && EFFECT_PATH_TARGET.test(target)) {
        names.push({ what: 'paths', name: target });
      }
    }
  }
  return names;
}

function pluginNames(plugins: unknown): readonly ConfigName[] {
  const names: ConfigName[] = [];
  for (const plugin of isArray(plugins) ? plugins : []) {
    const name = isRecord(plugin) ? plugin['name'] : undefined;
    if (typeof name === 'string' && isEffectPackage(name)) names.push({ what: 'plugins', name });
  }
  return names;
}

function tsconfigFindings(file: string, text: string): readonly CheckFinding[] {
  const parsed: unknown = parseConfigFileTextToJson(file, text).config;
  const options = isRecord(parsed) ? parsed['compilerOptions'] : undefined;
  if (!isRecord(options)) return [];
  const names = [...pathNames(options['paths']), ...pluginNames(options['plugins'])];
  return names.map(({ what, name }) => {
    const line = lineOf(text, name);
    return {
      rule: 'CK-04',
      file,
      ...(line === undefined ? {} : { line }),
      message: `\`${name}\` is still referenced in \`compilerOptions.${what}\`; remove it.`,
    };
  });
}

export type LintSource = 'eslint' | 'oxlint';

type ReadLintConfig = (source: LintSource, path: string) => Promise<string | undefined>;

function lintSourceOf(name: string): LintSource | undefined {
  if (name === '.oxlintrc.json') return 'oxlint';
  return /^eslint\.config\.[cm]?[jt]s$/.test(name) ? 'eslint' : undefined;
}

async function configText(ports: Ports, path: string): Promise<string | undefined> {
  if (!isLintFile(path)) return ports.fs.readText(path);
  const read = await run(reachableText(ports, path));
  return read.kind === 'ok' ? read.value : panic(causeOf(read));
}

export async function checkConfigs(
  cwd: string,
  ports: Ports,
  readLintConfig?: ReadLintConfig,
): Promise<readonly CheckFinding[]> {
  const names = [...(await ports.fs.list(cwd))].toSorted();
  const findings: CheckFinding[] = [];
  for (const name of names) {
    if (TSCONFIGS.test(name)) {
      findings.push(...tsconfigFindings(name, await ports.fs.readText(join(cwd, name))));
    } else if (TEXT_CONFIGS.test(name)) {
      const path = join(cwd, name);
      const source = lintSourceOf(name);
      const text =
        source === undefined || readLintConfig === undefined
          ? await configText(ports, path)
          : await readLintConfig(source, path);
      if (text !== undefined) findings.push(...textFindings(name, text));
    }
  }
  for (const path of SETUP_PATHS) {
    const text = await configText(ports, join(cwd, path));
    if (text !== undefined) findings.push(...textFindings(path, text));
  }
  return findings;
}
