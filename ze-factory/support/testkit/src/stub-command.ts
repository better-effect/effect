import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from '@better-effect/zf-model/internal/model.ts';

export interface StubRule {
  readonly match: readonly string[];
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exit?: number;
  readonly delay?: number;
  readonly ignoreTerm?: boolean;
}

export interface StubCommand {
  readonly command: Command;
  readonly calls: () => readonly (readonly string[])[];
}

export const STUB_FILE = 'stub.mjs';
export const STUB_RULES_FILE = 'rules.json';
export const STUB_CALLS_FILE = 'calls.jsonl';
export const STUB_NO_MATCH_EXIT = 127;

export const STUB_SOURCE = `import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
const folder = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
appendFileSync(path.join(folder, '${STUB_CALLS_FILE}'), JSON.stringify(args) + '\\n');
const rules = JSON.parse(readFileSync(path.join(folder, '${STUB_RULES_FILE}'), 'utf8'));
const rule = rules.find((r) => r.match.every((word, i) => args[i] === word));
const finish = () => {
  if (rule === undefined) {
    process.stderr.write('no rule for ' + JSON.stringify(args));
    process.exitCode = ${String(STUB_NO_MATCH_EXIT)};
    return;
  }
  process.stdout.write(rule.stdout ?? '');
  process.stderr.write(rule.stderr ?? '');
  process.exitCode = rule.exit ?? 0;
};
if (rule?.ignoreTerm === true) process.on('SIGTERM', () => {});
const delay = rule?.delay ?? 0;
if (rule?.ignoreTerm === true || delay > 0) {
  setTimeout(() => {
    finish();
    process.exit();
  }, delay);
} else {
  finish();
}
`;

export function writeStubCommand(folder: string, rules: readonly StubRule[]): StubCommand {
  mkdirSync(folder, { recursive: true });
  const script = path.join(folder, STUB_FILE);
  const calls = path.join(folder, STUB_CALLS_FILE);
  writeFileSync(script, STUB_SOURCE);
  writeFileSync(path.join(folder, STUB_RULES_FILE), JSON.stringify(rules));
  appendFileSync(calls, '');
  return {
    command: [process.execPath, script],
    calls: () =>
      existsSync(calls)
        ? readFileSync(calls, 'utf8')
            .split('\n')
            .filter((line) => line !== '')
            .map((line): readonly string[] => {
              const parsed: unknown = JSON.parse(line);
              return Array.isArray(parsed) ? parsed.map(String) : [];
            })
        : [],
  };
}
