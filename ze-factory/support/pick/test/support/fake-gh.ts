import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isArray } from '@better-effect/kernel/guards';

export interface FakeGh {
  readonly command: string;
  readonly calls: () => readonly (readonly string[])[];
  readonly plan: (answers: Readonly<Record<string, unknown>>) => void;
}

const BODY = `
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + '\\n');
const plan = JSON.parse(fs.readFileSync(process.env.FAKE_GH_PLAN, 'utf8'));
const url = args[2] ?? '';
const kind = url.includes('state=all') ? 'since' : 'full';
if (plan.fail === kind) {
  process.stderr.write(plan.failWith ?? 'gh: HTTP 404: Not Found');
  process.exit(1);
}
process.stdout.write(plan[kind] ?? '');
`;

export function fakeGh(folder: string): FakeGh {
  const command = path.join(folder, 'gh');
  const log = path.join(folder, 'gh-log');
  const planFile = path.join(folder, 'gh-plan.json');
  writeFileSync(command, `#!${process.execPath}\n${BODY}`);
  chmodSync(command, 0o755);
  writeFileSync(planFile, '{}');
  process.env['FAKE_GH_LOG'] = log;
  process.env['FAKE_GH_PLAN'] = planFile;
  appendFileSync(log, '');
  return {
    command,
    calls: () =>
      existsSync(log)
        ? readFileSync(log, 'utf8')
            .split('\n')
            .filter((line) => line !== '')
            .map((line): readonly string[] => {
              const parsed: unknown = JSON.parse(line);
              return isArray(parsed) ? parsed.map(String) : [];
            })
        : [],
    plan: (answers) => {
      writeFileSync(planFile, JSON.stringify(answers));
    },
  };
}
