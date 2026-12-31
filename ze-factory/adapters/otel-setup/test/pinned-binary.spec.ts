import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { SetupReport } from '@better-effect/zf-harness-contract/otel';
import { SETUP_SYSTEM, spawnCommand } from '../src/airlocks/setup-system.ts';
import { binaryCurrent, installBinary } from '../src/pinned-binary.ts';
import type { PinnedBinary } from '../src/pinned-binary.ts';
import { ranOf } from '../src/setup-probes.ts';
import { pathsOf } from '../src/setup-context.ts';
import type { Setup } from '../src/setup-context.ts';
import { messageOf, runFast } from './support/setup-bed.ts';

const MEMBER = 'tool-1.2.3/tool';

describe('pinned binary: unit tests generated from this BDD description: Given an archive with one binary in a folder and its checksum, When installBinary runs, Then the binary is unpacked, can run and is not fetched again (OTPB-01), a wrong or a missing checksum installs nothing (OTPB-02), an archive that is absent, broken or without the binary gives the command that failed (OTPB-03), and an older binary is not current (OTPB-04)', () => {
  let root = '';
  let lines: string[] = [];

  function setupOf(): Setup {
    return {
      paths: pathsOf({ HOME: root }),
      platform: { os: 'linux', cpu: 'arm64', uid: 501 },
      env: {},
      report: new SetupReport((line) => lines.push(line)),
      now: 0,
      system: SETUP_SYSTEM,
      command: (program, args) =>
        program.startsWith(root)
          ? { status: 0, stdout: readFileSync(program, 'utf8'), stderr: '' }
          : ranOf(spawnCommand(program, args)),
    };
  }

  function pinOf(change: Partial<PinnedBinary> = {}): PinnedBinary {
    const archive = path.join(root, 'tool.tar.gz');
    return {
      name: 'tool',
      version: '1.2.3',
      versionArgs: ['version'],
      bin: path.join(root, 'bin', 'tool'),
      asset: 'tool.tar.gz',
      url: pathToFileURL(archive).href,
      sha256: createHash('sha256').update(readFileSync(archive)).digest('hex'),
      member: MEMBER,
      ...change,
    };
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'pinned-binary-spec.'));
    lines = [];
    mkdirSync(path.join(root, 'tool-1.2.3'));
    writeFileSync(path.join(root, MEMBER), 'tool v1.2.3');
    spawnSync('tar', ['-czf', path.join(root, 'tool.tar.gz'), '-C', root, 'tool-1.2.3']);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[OTPB-01] the binary comes out of its folder, can run and is fetched once (valid)', async () => {
    const pin = pinOf();
    expect((await runFast(installBinary(setupOf(), pin))).kind).toBe('ok');
    expect(statSync(pin.bin).mode & 0o777).toBe(0o755);
    expect(await runFast(binaryCurrent(setupOf(), pin))).toStrictEqual({ kind: 'ok', value: true });
    expect(lines).toStrictEqual([
      'downloading tool.tar.gz',
      `changed: installed tool 1.2.3 (${pin.bin})`,
    ]);
    await runFast(installBinary(setupOf(), pin));
    expect(lines).toHaveLength(2);
  });

  it('[OTPB-02] a wrong checksum and a system with no checksum install nothing (invalid)', async () => {
    for (const [sha256, want] of [
      ['0'.repeat(64), '0'.repeat(64)],
      [undefined, 'none'],
    ] as const) {
      const pin = pinOf({ sha256 });
      expect(messageOf(await runFast(installBinary(setupOf(), pin)))).toContain(
        `checksum mismatch for tool.tar.gz (want ${want}`,
      );
      expect(existsSync(pin.bin)).toBe(false);
    }
  });

  it('[OTPB-03] an absent archive and one without the binary name the command that failed (exceptional)', async () => {
    const absent = pinOf({ url: pathToFileURL(path.join(root, 'none')).href });
    expect(messageOf(await runFast(installBinary(setupOf(), absent)))).toContain(
      'download of tool.tar.gz failed',
    );
    const empty = pinOf({ member: 'tool-1.2.3/other' });
    expect(messageOf(await runFast(installBinary(setupOf(), empty)))).toContain('tar failed');
    expect(existsSync(empty.bin)).toBe(false);
  });

  it('[OTPB-04] a binary of another version and a file that cannot run are not current (invalid)', async () => {
    const pin = pinOf();
    mkdirSync(path.dirname(pin.bin));
    writeFileSync(pin.bin, 'tool v1.2.2');
    expect(await runFast(binaryCurrent(setupOf(), pin))).toStrictEqual({
      kind: 'ok',
      value: false,
    });
    chmodSync(pin.bin, 0o755);
    expect(await runFast(binaryCurrent(setupOf(), pin))).toStrictEqual({
      kind: 'ok',
      value: false,
    });
  });
});
