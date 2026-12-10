import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { airlock, err, ok, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { oxfmtBin } from '../pr-size.ts';
import { createOxlintReplay, isOxlintEntry, ruleOfEntry } from './oxlint-fix.ts';
import { errorMessage, isRecordOrArray, isString, propertyOf } from '@better-effect/kernel/guards';
import { SweepError } from '../sweep-error.ts';

export const CORE_PLUGIN_KEY = '@';
export const FORMATTER_OUTPUT_LIMIT = 67_108_864;
export const FIXABLE_VALUES: readonly string[] = Object.freeze(['code', 'whitespace']);

export interface Sweeper {
  readonly hasAutofix: (file: string, rule: string) => Promise<Result<boolean, SweepError>>;
  readonly sweptText: (
    file: string,
    rule: string,
    text: string,
  ) => Promise<Result<string, SweepError>>;
}

const sweeping = airlock({
  classify: (thrown) => new SweepError({ message: errorMessage(thrown) }),
  retryOnError: false,
});

async function attempt<T>(work: () => Promise<T>): Promise<Result<T, SweepError>> {
  return run(sweeping(work));
}

export function pluginKeyOf(rule: string): string {
  const slash = rule.lastIndexOf('/');
  return slash < 0 ? CORE_PLUGIN_KEY : rule.slice(0, slash);
}

export function ruleNameOf(rule: string): string {
  return rule.slice(rule.lastIndexOf('/') + 1);
}

function isFixable(calculated: unknown, rule: string): boolean {
  const plugins = propertyOf(calculated, 'plugins', isRecordOrArray);
  const plugin = propertyOf(plugins, pluginKeyOf(rule), isRecordOrArray);
  const rules = propertyOf(plugin, 'rules', isRecordOrArray);
  const entry = propertyOf(rules, ruleNameOf(rule), isRecordOrArray);
  const meta = propertyOf(entry, 'meta', isRecordOrArray);
  const fixable = propertyOf(meta, 'fixable', isString);
  return fixable !== undefined && FIXABLE_VALUES.includes(fixable);
}

function formatted(root: string, file: string, text: string): Result<string, SweepError> {
  const result = spawnSync(execPath, [oxfmtBin(), `--stdin-filepath=${file}`], {
    cwd: root,
    input: text,
    encoding: 'utf8',
    maxBuffer: FORMATTER_OUTPUT_LIMIT,
  });
  return result.status === 0
    ? ok(result.stdout)
    : err(new SweepError({ message: `the formatter cannot run on ${file}` }));
}

export function createSweeper(config: readonly Linter.Config[], root: string): Sweeper {
  const reader = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: [...config] });
  const fixers = new Map<string, ESLint>();
  const fixerOf = (rule: string): ESLint => {
    const known = fixers.get(rule);
    if (known !== undefined) return known;
    const created = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: [...config],
      fix: true,
      ruleFilter: ({ ruleId }) => ruleId === rule,
    });
    fixers.set(rule, created);
    return created;
  };
  const oxlint = createOxlintReplay(root, (file, text) => formatted(root, file, text));
  return {
    hasAutofix: async (file, rule) => {
      if (isOxlintEntry(rule)) return await oxlint.hasReplay(ruleOfEntry(rule));
      const calculated = await attempt(
        async (): Promise<unknown> => await reader.calculateConfigForFile(path.join(root, file)),
      );
      return calculated.kind === 'ok' ? ok(isFixable(calculated.value, rule)) : calculated;
    },
    sweptText: async (file, rule, text) => {
      if (isOxlintEntry(rule)) return await oxlint.replayedText(file, ruleOfEntry(rule), text);
      const linted = await attempt(
        async () => await fixerOf(rule).lintText(text, { filePath: path.join(root, file) }),
      );
      if (linted.kind !== 'ok') return linted;
      return formatted(root, file, linted.value[0]?.output ?? text);
    },
  };
}
