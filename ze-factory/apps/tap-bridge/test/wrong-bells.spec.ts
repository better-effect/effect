import { ok } from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import type { Bell } from '../src/airlocks/files.ts';

type Fault = 'none' | 'ignores-live' | 'rings-on-removal' | 'forgets';
type Listener = (name: string) => void;

const LATE_MS = 5_000;
const QUIET_MS = 700;
const FAULTS: readonly Fault[] = ['none', 'ignores-live', 'rings-on-removal', 'forgets'];

function bellOf(folder: string, fault: Fault): { bell: Bell; notify: Listener } {
  let rung = false;
  let wake: (() => void) | undefined;
  const watcher = watch(folder, { persistent: false }, () => undefined);
  const notify: Listener = (name) => {
    if (!name.endsWith('.json')) return;
    if (fault !== 'rings-on-removal' && !existsSync(path.join(folder, name))) return;
    if (fault !== 'forgets') rung = true;
    if (fault !== 'ignores-live') wake?.();
  };
  const bell: Bell = {
    rest: async (sleeping) => {
      if (!rung) {
        const ringing = new Promise<void>((resolve) => {
          wake = resolve;
        });
        await Promise.race([sleeping, ringing]);
      }
      rung = false;
    },
    close: () => {
      watcher.close();
    },
  };
  return { bell, notify };
}

async function rings(bell: Bell, ms: number): Promise<boolean> {
  let slept = false;
  async function sleep(): Promise<void> {
    await DEFAULT_CLOCK.sleep(ms);
    slept = true;
  }
  await bell.rest(sleep());
  return !slept;
}

describe('wrong bells', () => {
  for (const fault of FAULTS) {
    it(`[MX-2125-SP05] the steps of SP-05 with the fault ${fault}`, async () => {
      const watched = (): { spool: string; bell: Bell; notify: Listener } => {
        const spool = mkdtempSync(path.join(tmpdir(), 'chat-spool-'));
        return { spool, ...bellOf(spool, fault) };
      };
      const during = watched();
      const waiting = rings(during.bell, LATE_MS);
      writeFileSync(path.join(during.spool, 'b.json'), '{}');
      during.notify('b.json');
      expect(await waiting).toBe(true);
      const removal = watched();
      const gone = path.join(removal.spool, 'a.json');
      writeFileSync(gone, '{}');
      removal.notify('a.json');
      ok(await rings(removal.bell, QUIET_MS), 'removal: the write of a.json did not ring');
      rmSync(gone);
      removal.notify('a.json');
      expect(await rings(removal.bell, QUIET_MS)).toBe(false);
      const earlier = watched();
      writeFileSync(path.join(earlier.spool, 'b.json'), '{}');
      earlier.notify('b.json');
      expect(await rings(earlier.bell, QUIET_MS)).toBe(true);
    }, 30_000);
  }
});
