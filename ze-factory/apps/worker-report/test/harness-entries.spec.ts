import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import type { SessionTelemetry } from '@better-effect/tools-otel-report';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import { sessionDirectory } from '../src/airlocks/session-files.ts';
import { costView } from '../src/cost.ts';
import { harnessHomesIn } from '../src/director-rows.ts';
import { isAlive, parseProcessList } from '../src/index.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const FOLDER = '/work/pi';

function entry(id: 'pi' | 'po', more: Partial<HarnessTelemetry> = {}): HarnessTelemetry {
  return { ...fakeHarness(id).usage, ...more };
}

const PI = entry('pi', { processNames: ['pi', 'pi-agent'] });
const PO = entry('po', {
  quirks: { slotPromptResetsReads: false, oneShotIsIdle: false, sharedProcess: true },
});

function session(harness: string): SessionTelemetry {
  return {
    key: { harness, sessionID: 's-1' },
    slot: undefined,
    brief: undefined,
    model: undefined,
    firstEventAt: NOW,
    lastEventAt: NOW,
    state: { kind: 'idle', since: NOW },
    verdict: { kind: 'ok' },
    counts: {
      modelCalls: 0,
      toolCalls: 0,
      apiErrors: 0,
      tokensIn: 0,
      tokensCached: 0,
      tokensOut: 0,
      cost: 0,
      unpriced: [],
    },
    slow: { model: 0, tools: 0, firstToken: 0, slowestTools: [] },
    reads: [],
  };
}

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('harness entries in worker-report: unit tests generated from this BDD description: Given the usage entries that the caller passes to worker-report and no name of a harness in its code, When processes are listed, a session is judged alive, session files are looked up and the silent harnesses of a cost view are named, Then each process takes the harness of the entry that names its command and a command of no entry is dropped (HER-01), a session is alive by its own folder unless the entry says its harness shares one process (HER-02), a harness that no entry names has no session files, also when the Codex day folders hold its session, and a lookup that fails on the disk is a failure (HER-03), but a profile that cannot be read does not hide a session in the home of the person (HER-05), and a home that the variable of the harness names is searched too (HER-06), and the silent harnesses are the ones of the list that sends no tokens (HER-04)', () => {
  it('[HER-01] a process takes the harness of the entry that names its command, and an unknown command, an empty text and an empty entry list give nothing (valid, invalid, exceptional)', () => {
    const text = ' 10 /bin/pi --x\n 11 /usr/bin/pi-agent\n 12 /bin/po\n 13 /bin/sh -c x\n';
    expect(parseProcessList(text, [PI, PO])).toStrictEqual([
      { pid: 10, harness: 'pi' },
      { pid: 11, harness: 'pi' },
      { pid: 12, harness: 'po' },
    ]);
    expect(parseProcessList(text, [PO])).toStrictEqual([{ pid: 12, harness: 'po' }]);
    expect(parseProcessList(text, [])).toStrictEqual([]);
    expect(parseProcessList('', [PI])).toStrictEqual([]);
    expect(parseProcessList(' 1 /bin/claude\n', [PI])).toStrictEqual([]);
  });

  it('[HER-02] a session is alive by the folder of its own process, and by any process of its harness when the entry says the harness shares one (valid, invalid)', () => {
    const own = [{ pid: 1, harness: 'pi', directory: FOLDER }];
    const entries = [PI, PO];
    expect(isAlive(entries, session('pi'), FOLDER, own)).toBe(true);
    expect(isAlive(entries, session('pi'), '/elsewhere', own)).toBe(false);
    expect(isAlive(entries, session('pi'), undefined, own)).toBeUndefined();
    const shared = [{ pid: 2, harness: 'po', directory: '/' }];
    expect(isAlive(entries, session('po'), undefined, shared)).toBe(true);
    expect(isAlive(entries, session('po'), undefined, own)).toBe(false);
    expect(isAlive(entries, session('ghost'), undefined, shared)).toBeUndefined();
    expect(isAlive(entries, session('pi'), FOLDER, undefined)).toBeUndefined();
  });

  it('[HER-03] a harness with no entry has no session files even when the Codex day folders hold its session, an entry gets the home and the session, and a disk error is a failure (invalid, exceptional)', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'worker-report-entries-'));
    folders.push(home);
    const name = '019b0000-aaaa-7000-8000-000000000002';
    const day = path.join(home, '.codex', 'sessions', '2026', '12', '20');
    mkdirSync(day, { recursive: true });
    writeFileSync(path.join(day, `rollout-${name}.jsonl`), '{"cwd":"/work/x"}\n');
    expect(sessionDirectory(OTEL_ENTRIES, home, 'codex', name, NOW)).toStrictEqual({
      kind: 'ok',
      value: '/work/x',
    });
    expect(sessionDirectory(OTEL_ENTRIES, home, 'pi', name, NOW)).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(sessionDirectory([], home, 'codex', name, NOW)).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    const profile = path.join(home, 'profiles', 'codex');
    const mine = '019b0000-aaaa-7000-8000-000000000003';
    const other = path.join(profile, 'sessions', '2026', '12', '21');
    mkdirSync(other, { recursive: true });
    writeFileSync(path.join(other, `rollout-${mine}.jsonl`), '{"cwd":"/work/profile"}\n');
    const inProfile = (sessionID: string) =>
      sessionDirectory(OTEL_ENTRIES, home, 'codex', sessionID, NOW, [profile]);
    expect(inProfile(mine)).toStrictEqual({ kind: 'ok', value: '/work/profile' });
    expect(inProfile(name)).toStrictEqual({ kind: 'ok', value: '/work/x' });
    const seen: string[] = [];
    const recording = entry('pi', {
      sessionDirectory: (_files, given, text) => {
        seen.push(`${given}|${text}`);
        return '/work/pi';
      },
    });
    expect(sessionDirectory([recording], home, 'pi', 'ses', NOW)).toStrictEqual({
      kind: 'ok',
      value: '/work/pi',
    });
    expect(seen).toStrictEqual([`${home}|ses`]);
    const failing = entry('pi', {
      sessionDirectory: (files) => files.list(path.join(home, 'nope')).at(0),
    });
    expect(sessionDirectory([failing], home, 'pi', 'ses', NOW).kind).toBe('failure');
  });

  it('[HER-04] the silent harnesses are the harnesses of the given list that sent no tokens, and none for an empty list (valid, exceptional)', () => {
    const usage = [
      {
        harness: 'pi',
        sessionID: 's',
        time: NOW,
        model: 'm',
        tokensIn: 1,
        tokensCached: 0,
        tokensOut: 0,
        cost: 0,
      },
    ];
    const input = {
      usage,
      slots: new Map(),
      windows: [],
      pulls: new Map(),
      prices: { checked: '2026-12-21', models: {} },
    };
    expect(costView({ ...input, harnesses: ['pi', 'po', 'pu'] }).noTokens).toStrictEqual([
      'po',
      'pu',
    ]);
    expect(costView({ ...input, harnesses: ['pi'] }).noTokens).toStrictEqual([]);
    expect(costView({ ...input, harnesses: [] }).noTokens).toStrictEqual([]);
  });

  it('[HER-05] a profile that cannot be read does not stop the lookup in the home, and its failure shows when the home has nothing (invalid, exceptional)', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'worker-report-profile-'));
    folders.push(home);
    const profile = path.join(home, 'profiles', 'codex');
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, 'sessions'), 'no folder');
    const name = '019b0000-aaaa-7000-8000-000000000004';
    const find = () => sessionDirectory(OTEL_ENTRIES, home, 'codex', name, NOW, [profile]);
    expect(find().kind).toBe('failure');
    const day = path.join(home, '.codex', 'sessions', '2026', '12', '20');
    mkdirSync(day, { recursive: true });
    writeFileSync(path.join(day, `rollout-${name}.jsonl`), '{"cwd":"/work/home"}\n');
    expect(find()).toStrictEqual({ kind: 'ok', value: '/work/home' });
  });

  it('[HER-06] the homes are the profile and the one that CODEX_HOME or GROK_HOME names, and a session there is found (valid, invalid, exceptional)', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'worker-report-named-'));
    folders.push(base);
    const named = path.join(base, 'named');
    const homes = (env: Record<string, string>, harness: string) =>
      harnessHomesIn(OTEL_ENTRIES, { AGENT_DIRECTOR_HOME: '/director', ...env }, harness);
    expect(homes({ GROK_HOME: named }, 'grok')).toStrictEqual(['/director/profiles/grok', named]);
    expect(homes({ CODEX_HOME: named }, 'codex')).toStrictEqual([
      '/director/profiles/codex',
      named,
    ]);
    expect(homes({ GROK_HOME: ' ' }, 'grok')).toStrictEqual(['/director/profiles/grok']);
    expect(homes({ GROK_HOME: named }, 'ghost')).toStrictEqual(['/director/profiles/ghost']);
    const find = (harness: string, name: string, env: Record<string, string>) =>
      sessionDirectory(OTEL_ENTRIES, base, harness, name, NOW, homes(env, harness));
    mkdirSync(path.join(named, 'sessions', '%2Fwork%2Fgrok', 'ses-1'), { recursive: true });
    expect(find('grok', 'ses-1', { GROK_HOME: named })).toStrictEqual({
      kind: 'ok',
      value: '/work/grok',
    });
    expect(find('grok', 'ses-1', {})).toStrictEqual({ kind: 'ok', value: undefined });
    const day = path.join(named, 'sessions', '2026', '12', '20');
    mkdirSync(day, { recursive: true });
    writeFileSync(path.join(day, 'rollout-ses-2.jsonl'), '{"cwd":"/work/codex"}\n');
    expect(find('codex', 'ses-2', { CODEX_HOME: named })).toStrictEqual({
      kind: 'ok',
      value: '/work/codex',
    });
  });
});
