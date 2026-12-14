import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ok, op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { Op, Result } from '@better-effect/kernel';
import { parseJson, readTextFile, realPath, resolveModule } from './airlocks/lint-parity-io.ts';
import { LintParityError } from './errors.ts';
import { LINT_ENTRY, OXLINT_PRESET_DIR, PLUGIN_PREFIX, PRESET_OF, REPO_ROOT } from './model.ts';
import type { FixtureName, HostName, ParityFinding } from './model.ts';

export interface HostCli {
  readonly lint: readonly string[];
  readonly fix: readonly string[];
  readonly parse: (
    stdout: string,
    cwd: string,
  ) => Op<Result<readonly ParityFinding[], LintParityError>>;
}

function isUnknownList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function asArray(value: unknown): readonly unknown[] {
  return isUnknownList(value) ? value : [];
}

export function toPosix(file: string): string {
  return file.split(path.sep).join('/');
}

export function numberOf(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

export function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export const relativeFile = (cwd: string, file: string): Op<Result<string, LintParityError>> =>
  op('relativeFile')(async () => {
    if (!path.isAbsolute(file)) return ok(file);
    const root = await realPath(cwd);
    if (root.kind !== 'ok') return root;
    const target = await realPath(file);
    if (target.kind !== 'ok') return target;
    return ok(toPosix(path.relative(root.value, target.value)));
  });

export const oxlintRules = (
  fixture: FixtureName,
): Op<Result<Readonly<Record<string, unknown>>, LintParityError>> =>
  op('oxlintRules')(async () => {
    const preset = PRESET_OF[fixture];
    const text = await readTextFile(path.join(OXLINT_PRESET_DIR, `${preset}.json`));
    if (text.kind !== 'ok') return text;
    const parsed = await parseJson(text.value, `${preset} preset`);
    if (parsed.kind !== 'ok') return parsed;
    if (!isRecord(parsed.value) || !isRecord(parsed.value['rules'])) {
      return {
        kind: 'failure',
        error: new LintParityError({ message: `oxlint preset ${preset} has no rules` }),
      };
    }
    return ok(parsed.value['rules']);
  });

export const hostConfig = (
  host: HostName,
  fixture: FixtureName,
  rules: unknown,
): Op<Result<readonly [string, string], LintParityError>> =>
  op('hostConfig')(async () => {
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
      return ok(['.oxlintrc.json', `${JSON.stringify(config, null, 2)}\n`]);
    }
    if (host === 'eslint') {
      const resolved = await resolveModule(
        path.join(REPO_ROOT, 'package.json'),
        'typescript-eslint',
      );
      if (resolved.kind !== 'ok') return resolved;
      const parser = JSON.stringify(pathToFileURL(resolved.value).href);
      return ok([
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
      ]);
    }
    return ok([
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
    ]);
  });

export const parseRslint = (
  stdout: string,
  cwd: string,
): Op<Result<readonly ParityFinding[], LintParityError>> =>
  op('parseRslint')(async (ctx) => {
    const out: ParityFinding[] = [];
    for (const line of stdout.split('\n')) {
      if (!line.startsWith('{')) continue;
      const entry = await parseJson(line, 'rslint output');
      if (entry.kind !== 'ok') return entry;
      if (!isRecord(entry.value) || !isRecord(entry.value['range'])) continue;
      const start = entry.value['range']['start'];
      if (!isRecord(start)) continue;
      const file = await ctx.use(relativeFile(cwd, stringOf(entry.value['filePath'])));
      if (file.kind !== 'ok') return file;
      out.push({
        rule: stringOf(entry.value['ruleName']),
        file: file.value,
        line: numberOf(start['line']),
        col: numberOf(start['column']),
      });
    }
    return ok(out);
  });

export const parseEslint = (
  stdout: string,
  cwd: string,
): Op<Result<readonly ParityFinding[], LintParityError>> =>
  op('parseEslint')(async (ctx) => {
    const parsed = await parseJson(stdout, 'eslint output');
    if (parsed.kind !== 'ok') return parsed;
    const out: ParityFinding[] = [];
    for (const file of asArray(parsed.value)) {
      if (!isRecord(file)) continue;
      for (const message of asArray(file['messages'])) {
        if (!isRecord(message)) continue;
        const relative = await ctx.use(relativeFile(cwd, stringOf(file['filePath'])));
        if (relative.kind !== 'ok') return relative;
        const id = stringOf(message['ruleId']);
        out.push({
          rule: id === '' ? 'fatal' : id,
          file: relative.value,
          line: numberOf(message['line']),
          col: numberOf(message['column']),
        });
      }
    }
    return ok(out);
  });

function oxlintRuleId(code: string): string {
  const match = /^(.*)\((.*)\)$/.exec(code);
  if (match === null) return code;
  return match[1] === 'eslint' ? String(match[2]) : `${String(match[1])}/${String(match[2])}`;
}

export const parseOxlint = (
  stdout: string,
  cwd: string,
): Op<Result<readonly ParityFinding[], LintParityError>> =>
  op('parseOxlint')(async (ctx) => {
    const parsed = await parseJson(stdout, 'oxlint output');
    if (parsed.kind !== 'ok') return parsed;
    const out: ParityFinding[] = [];
    const diagnostics = isRecord(parsed.value) ? parsed.value['diagnostics'] : [];
    for (const diagnostic of asArray(diagnostics)) {
      if (!isRecord(diagnostic)) continue;
      const label = asArray(diagnostic['labels']).find(isRecord);
      const span = isRecord(label) ? label['span'] : undefined;
      const relative = await ctx.use(relativeFile(cwd, stringOf(diagnostic['filename'])));
      if (relative.kind !== 'ok') return relative;
      out.push({
        rule: oxlintRuleId(stringOf(diagnostic['code'])),
        file: relative.value,
        line: isRecord(span) ? numberOf(span['line']) : 0,
        col: isRecord(span) ? numberOf(span['column']) : 0,
      });
    }
    return ok(out);
  });

export const CLI: Readonly<Record<HostName, HostCli>> = Object.freeze({
  rslint: Object.freeze({
    lint: Object.freeze(['--format', 'jsonline']),
    fix: Object.freeze(['--format', 'jsonline', '--fix']),
    parse: parseRslint,
  }),
  eslint: Object.freeze({
    lint: Object.freeze(['-f', 'json', 'src']),
    fix: Object.freeze(['-f', 'json', '--fix', 'src']),
    parse: parseEslint,
  }),
  oxlint: Object.freeze({
    lint: Object.freeze(['--format', 'json', 'src']),
    fix: Object.freeze(['--format', 'json', '--fix', 'src']),
    parse: parseOxlint,
  }),
});
