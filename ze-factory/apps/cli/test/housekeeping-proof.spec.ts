import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { liveRunDirs, removeOldRunFolders } from '@better-effect/zf-director';
import { directorFiles } from '@better-effect/zf-host-node';
import { fakeLog, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';

const DAY_S = 86_400;
const NOW_S = 1_800_000_000;
const DAYS = 90;
const PER_DAY = 30;
const PROOF_MS = 300_000;

let base = '';

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'zf-proof-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

interface Made {
  readonly dir: string;
  readonly ageDays: number;
  readonly failed: boolean;
}

function fill(root: string): readonly Made[] {
  const made: Made[] = [];
  for (let day = 0; day < DAYS; day += 1) {
    for (let each = 0; each < PER_DAY; each += 1) {
      const failed = each % 10 === 0;
      const dir = path.join(root, 'octo', 'mbp', `mbp-worker-${String(each)}@d${String(day)}`);
      mkdirSync(path.join(dir, 'logs'), { recursive: true });
      writeFileSync(path.join(dir, 'run-id'), 'x');
      writeFileSync(path.join(dir, 'logs', 'gh.jsonl'), 'x');
      if (failed) {
        writeFileSync(
          path.join(dir, 'ending.json'),
          JSON.stringify({ version: 1, runId: 'x', ending: { outcome: 'failed' } }),
        );
      }
      const at = NOW_S - day * DAY_S - 3600;
      for (const file of ['run-id', 'logs/gh.jsonl', 'logs', ...(failed ? ['ending.json'] : [])]) {
        utimesSync(path.join(dir, file), at, at);
      }
      utimesSync(dir, at, at);
      made.push({ dir, ageDays: day, failed });
    }
  }
  return made;
}

describe('housekeeping proof: unit tests generated from this BDD description: Given 2700 run folders on a real disk spread over 90 days, a tenth of them failed, and one live run of the state, When one housekeeping pass removes the run folders past their retention, Then no folder older than 14 days remains except a failed one younger than 30 days, no younger folder is removed, and the folder of the live run stays', () => {
  it(
    '[ADHK-09] one pass leaves only the folders inside their retention and keeps the live run (valid)',
    async () => {
      const root = path.join(base, 'common', 'scratch');
      const made = fill(root);
      expect(made).toHaveLength(DAYS * PER_DAY);
      const liveDir = made.find((each) => each.ageDays === 80 && !each.failed)?.dir ?? '';
      const state = sampleState({
        slots: [sampleSlot({ run: sampleRun({ runDir: liveDir }) })],
      });
      const files = directorFiles({
        home: path.join(base, 'home'),
        commonDir: path.join(base, 'common'),
        scratchFolder: 'scratch',
        pid: 1,
        isAlive: () => true,
      });
      const log = fakeLog();
      const result = await run(
        removeOldRunFolders({
          runs: files.runs,
          root,
          home: path.join(base, 'home'),
          live: liveRunDirs(state),
          now: NOW_S * 1000,
          days: 14,
          failedDays: 30,
          log,
        }),
      );
      const keeps = (each: Made): boolean =>
        each.dir === liveDir || each.ageDays < (each.failed ? 30 : 14);
      const expectedLeft = made.filter(keeps);
      expect(result.kind === 'ok' ? result.value : undefined).toBe(
        made.length - expectedLeft.length,
      );
      for (const each of made) expect(existsSync(each.dir)).toBe(keeps(each));
      expect(log.events).toHaveLength(made.length - expectedLeft.length);
    },
    PROOF_MS,
  );
});
