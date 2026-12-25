import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { platform } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { VIEWER_LABEL, VIEWER_UI, VIEWER_UNIT } from '../src/viewer-texts.ts';
import { filesGone, makeBed, messageOf, textIn } from './support/setup-bed.ts';
import type { Bed } from './support/setup-bed.ts';

const OK = { kind: 'ok', value: 0 };
const FAILED = { kind: 'ok', value: 1 };
const EXPORTER = 'otlp_grpc/viewer';

describe('trace viewer setup: unit tests generated from this BDD description: Given a home with the collector binary and a stand-in for each system command, When setup-otel runs with --viewer, Then the viewer and the collector are set up, the collector sends the director traces to the viewer, and no harness is touched (OTVW-01), a second run changes nothing (OTVW-02), a later plain setup keeps the viewer in the collector config (OTVW-03), a check with no viewer passes and names it as skipped (OTVW-04), a viewer that is down is skipped by the plain check and fails the check that asks for it (OTVW-05), a download with a wrong checksum, a failed download and a refused config install no viewer and leave the collector alone (OTVW-06, OTVW-07), --uninstall removes both services and the viewer files (OTVW-08), and --viewer with --uninstall is a usage error that changes nothing (OTVW-09)', () => {
  let bed: Bed;

  const read = (name: string): string => textIn(bed.base, name);
  const viewerService = (): string =>
    platform === 'darwin'
      ? path.join(bed.home, 'Library', 'LaunchAgents', `${VIEWER_LABEL}.plist`)
      : path.join(bed.home, '.config', 'systemd', 'user', VIEWER_UNIT);

  beforeEach(() => {
    bed = makeBed();
  });

  afterEach(() => {
    bed.remove();
  });

  it('[OTVW-01] --viewer sets up the viewer and the collector and touches no harness (valid)', async () => {
    bed.withJaeger();
    expect(await bed.setupOtel('--viewer')).toStrictEqual(OK);
    expect(read('jaeger.yaml')).toContain('jaeger_query');
    expect(readFileSync(viewerService(), 'utf8')).toContain(path.join(bed.base, 'jaeger.yaml'));
    expect(read('config.yaml')).toContain(EXPORTER);
    expect(bed.lines).toContain(`OK   viewer page ${VIEWER_UI}`);
    expect(bed.lines).toContain('OK   port 14317 on loopback only');
    expect(bed.touched).toStrictEqual([]);
  });

  it('[OTVW-02] a second run changes nothing and restarts nothing (valid)', async () => {
    bed.withJaeger();
    await bed.setupOtel('--viewer');
    const starts = (): number =>
      bed.calls.filter((call) => /bootstrap|--user restart/u.test(call)).length;
    expect(starts()).toBe(2);
    expect(await bed.setupOtel('--viewer')).toStrictEqual(OK);
    expect(bed.lines).toContain('Nothing changed.');
    expect(bed.lines.filter((line) => line.startsWith('changed:'))).toStrictEqual([]);
    expect(starts()).toBe(0);
  });

  it('[OTVW-03] a plain setup and a plain check after --viewer keep the viewer exporter (valid)', async () => {
    bed.withJaeger();
    await bed.setupOtel('--viewer');
    expect(await bed.setupOtel()).toStrictEqual(OK);
    expect(read('config.yaml')).toContain(EXPORTER);
    expect(bed.lines).toContain('Nothing changed.');
    expect(bed.touched).toStrictEqual(['enable', 'check']);
    expect(await bed.setupOtel('--check')).toStrictEqual(OK);
    expect(bed.lines).toContain('OK   collector config');
  });

  it('[OTVW-04] a check with no viewer passes, and the check that asks for it fails (valid, invalid)', async () => {
    await bed.setupOtel();
    expect(read('config.yaml')).not.toContain(EXPORTER);
    expect(await bed.setupOtel('--check')).toStrictEqual(OK);
    expect(bed.lines).toContain('SKIP viewer is not installed (pnpm setup-otel --viewer)');
    expect(await bed.setupOtel('--check', '--viewer')).toStrictEqual(FAILED);
    expect(bed.lines).toContain('FAIL viewer is not installed (pnpm setup-otel --viewer)');
    expect(bed.touched).toStrictEqual(['check']);
  });

  it('[OTVW-05] a viewer that is down never fails the plain check, only the check that asks for it (exceptional)', async () => {
    bed.withJaeger();
    await bed.setupOtel('--viewer');
    bed.faults.add('ui-down');
    bed.hosts.set(14_317, 'none');
    bed.running.delete(platform === 'darwin' ? VIEWER_LABEL : VIEWER_UNIT);
    expect(await bed.setupOtel('--check')).toStrictEqual(OK);
    expect(bed.lines.filter((line) => line.startsWith('FAIL'))).toStrictEqual([]);
    expect(bed.lines.filter((line) => line.startsWith('SKIP'))).toHaveLength(3);
    expect(await bed.setupOtel('--check', '--viewer')).toStrictEqual(FAILED);
    expect(bed.lines).toContain(`FAIL viewer page ${VIEWER_UI} does not answer`);
    expect(bed.lines).toContain('FAIL port 14317: nothing listens');
  });

  it('[OTVW-06] a wrong checksum and a failed download install nothing and leave the collector alone (invalid, exceptional)', async () => {
    await bed.setupOtel();
    const collector = read('config.yaml');
    expect(messageOf(await bed.setupOtel('--viewer'))).toContain(
      'checksum mismatch for jaeger-2.23.0-',
    );
    bed.faults.add('offline');
    expect(messageOf(await bed.setupOtel('--viewer'))).toContain('no route');
    expect(filesGone(bed.base, ['bin/jaeger', 'jaeger.yaml'])).toBe(true);
    expect(existsSync(viewerService())).toBe(false);
    expect(read('config.yaml')).toBe(collector);
  });

  it('[OTVW-07] a config that the viewer refuses gives no service and no exporter (exceptional)', async () => {
    bed.withJaeger();
    await bed.setupOtel();
    bed.faults.add('refuse');
    expect(messageOf(await bed.setupOtel('--viewer'))).toContain(
      'the viewer refused the new config',
    );
    expect(existsSync(viewerService())).toBe(false);
    expect(read('config.yaml')).not.toContain(EXPORTER);
  });

  it('[OTVW-08] --uninstall removes both services, the binaries and the viewer config (valid)', async () => {
    bed.withJaeger();
    await bed.setupOtel('--viewer');
    expect(await bed.setupOtel('--uninstall')).toStrictEqual(OK);
    expect(filesGone(bed.base, ['bin', 'jaeger.yaml', 'config.yaml'])).toBe(true);
    expect([...bed.running]).toStrictEqual([]);
    expect(existsSync(viewerService())).toBe(false);
    expect(bed.lines).toContain('changed: removed the viewer config');
    expect(bed.touched).toStrictEqual(['disable']);
  });

  it('[OTVW-09] --viewer with --uninstall and an unknown word are usage errors that change nothing (invalid)', async () => {
    bed.withJaeger();
    await bed.setupOtel('--viewer');
    expect(await bed.setupOtel('--uninstall', '--viewer')).toMatchObject({
      kind: 'failure',
      error: { code: 2 },
    });
    expect(await bed.setupOtel('--viewer', '--bogus')).toMatchObject({
      kind: 'failure',
      error: { code: 2, message: 'unknown argument: --bogus' },
    });
    expect(existsSync(viewerService())).toBe(true);
    expect(bed.touched).toStrictEqual([]);
  });
});
