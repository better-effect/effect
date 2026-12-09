import { join } from 'node:path';
import { parseConfigFileTextToJson } from 'typescript';
import type { Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';
import { isEffectPackage } from './package-json.ts';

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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function textFindings(file: string, text: string): readonly CheckFinding[] {
  const found: CheckFinding[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const match = EFFECT_LITERAL.exec(line);
    if (match === null) return;
    found.push({
      rule: 'CK-04',
      file,
      line: index + 1,
      message: `\`${match[2] ?? 'effect'}\` is still referenced here (externals, aliases, plugins or setup); remove the reference.`,
    });
  });
  return found;
}

function lineOf(text: string, needle: string): number | undefined {
  const index = text.split(/\r?\n/).findIndex((line) => line.includes(`"${needle}"`));
  return index < 0 ? undefined : index + 1;
}

type ConfigName = { what: string; name: string };

const EFFECT_PATH_TARGET = Object.freeze(/(^|\/)(@effect\/|effect(\/|$))/);

function pathNames(paths: unknown): readonly ConfigName[] {
  if (!isRecord(paths)) return [];
  const names: ConfigName[] = [];
  for (const [alias, targets] of Object.entries(paths)) {
    if (isEffectPackage(alias.replace(/\/\*$/, ''))) names.push({ what: 'paths', name: alias });
    for (const target of isList(targets) ? targets : []) {
      if (typeof target === 'string' && EFFECT_PATH_TARGET.test(target)) {
        names.push({ what: 'paths', name: target });
      }
    }
  }
  return names;
}

function pluginNames(plugins: unknown): readonly ConfigName[] {
  const names: ConfigName[] = [];
  for (const plugin of isList(plugins) ? plugins : []) {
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

export async function checkConfigs(cwd: string, ports: Ports): Promise<readonly CheckFinding[]> {
  const names = [...(await ports.fs.list(cwd))].toSorted();
  const findings: CheckFinding[] = [];
  for (const name of names) {
    if (TSCONFIGS.test(name)) {
      findings.push(...tsconfigFindings(name, await ports.fs.readText(join(cwd, name))));
    } else if (TEXT_CONFIGS.test(name)) {
      findings.push(...textFindings(name, await ports.fs.readText(join(cwd, name))));
    }
  }
  for (const path of SETUP_PATHS) {
    if (await ports.fs.exists(join(cwd, path))) {
      findings.push(...textFindings(path, await ports.fs.readText(join(cwd, path))));
    }
  }
  return findings;
}
