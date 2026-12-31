import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { portProblem } from '../src/loopback-ports.ts';
import { checkCollector, installCollector, removeCollector } from '../src/setup-collector.ts';
import { COLLECTOR_LOG_LIMIT_BYTES, LABEL, SYSTEMD_UNIT } from '../src/setup-texts.ts';
import { restartService, serviceFile, serviceRunning } from '../src/user-service.ts';
import type { UserService } from '../src/user-service.ts';
import { makeBed, runFast } from './support/setup-bed.ts';
import type { Bed } from './support/setup-bed.ts';

const SYSTEMS = Object.freeze(['darwin', 'linux'] as const);

describe('daemon, user service and loopback ports: unit tests generated from this BDD description: Given the collector as a daemon on macOS and on Linux with a stand-in for each system command, When it is installed, checked and removed, Then the service file of that system is written and the service runs and goes away (OTDM-01), a refused config keeps the old one and restarts nothing (OTDM-02), a log over the cap is moved before the restart (OTDM-03), a service that does not start gives the reason of the system (OTDM-04), a running service is stopped before the new one starts (OTDM-05), and a port with no listener or with one beyond loopback is a problem (OTDM-06)', () => {
  let bed: Bed;

  const serviceOf = (): UserService => ({
    label: LABEL,
    unit: SYSTEMD_UNIT,
    plistFile: path.join(bed.home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    unitFile: path.join(bed.home, '.config', 'systemd', 'user', SYSTEMD_UNIT),
  });

  beforeEach(() => {
    bed = makeBed();
  });

  afterEach(() => {
    bed.remove();
  });

  it.each(SYSTEMS)(
    '[OTDM-01] on %s the install starts the service, the check passes and the removal ends it (valid)',
    async (os) => {
      const setup = bed.setup(os);
      const file = serviceFile(setup, serviceOf());
      expect((await runFast(installCollector(setup))).kind).toBe('ok');
      expect(readFileSync(file, 'utf8')).toContain(path.join(bed.base, 'config.yaml'));
      await runFast(checkCollector(setup));
      expect(setup.report.failed).toBe(false);
      expect(await runFast(serviceRunning(setup, serviceOf()))).toStrictEqual({
        kind: 'ok',
        value: true,
      });
      expect((await runFast(removeCollector(setup))).kind).toBe('ok');
      expect(existsSync(file)).toBe(false);
      expect(await runFast(serviceRunning(setup, serviceOf()))).toStrictEqual({
        kind: 'ok',
        value: false,
      });
    },
  );

  it('[OTDM-02] a refused config keeps the old config and starts nothing (invalid)', async () => {
    const setup = bed.setup('darwin');
    const conf = path.join(bed.base, 'config.yaml');
    writeFileSync(conf, 'old\n');
    bed.faults.add('refuse');
    expect(await runFast(installCollector(setup))).toMatchObject({
      kind: 'failure',
      error: {
        message: 'the collector refused the new config; the old config stays:\nbad key',
      },
    });
    expect(readFileSync(conf, 'utf8')).toBe('old\n');
    expect(bed.calls).toStrictEqual([]);
  });

  it('[OTDM-03] a collector.log over the cap is moved before the start (exceptional)', async () => {
    const log = path.join(bed.base, 'collector.log');
    writeFileSync(log, 'x'.repeat(COLLECTOR_LOG_LIMIT_BYTES + 1));
    await runFast(installCollector(bed.setup('darwin')));
    expect(existsSync(log)).toBe(false);
    expect(existsSync(`${log}.1`)).toBe(true);
    expect(bed.lines).toContain(`changed: moved a collector.log over 10 MB to ${log}.1`);
  });

  it('[OTDM-04] a service that does not start gives the reason of the system (exceptional)', async () => {
    bed.faults.add('no-start');
    expect(await runFast(restartService(bed.setup('darwin'), serviceOf()))).toMatchObject({
      kind: 'failure',
      error: { message: 'launchctl bootstrap failed: Input/output error' },
    });
    expect(await runFast(restartService(bed.setup('linux'), serviceOf()))).toMatchObject({
      kind: 'failure',
      error: { message: `systemctl --user restart ${SYSTEMD_UNIT} failed: Unit is masked` },
    });
  });

  it('[OTDM-05] a running service is stopped before the new one starts (valid)', async () => {
    const setup = bed.setup('darwin');
    await runFast(restartService(setup, serviceOf()));
    await runFast(restartService(setup, serviceOf()));
    expect(bed.calls.map((call) => call.split(' ')[1])).toStrictEqual([
      'print',
      'bootstrap',
      'print',
      'bootout',
      'print',
      'bootstrap',
    ]);
  });

  it('[OTDM-06] a port is right on loopback only (valid, invalid, exceptional)', async () => {
    const setup = bed.setup('linux');
    expect(await runFast(portProblem(setup, 4317))).toStrictEqual({ kind: 'ok', value: undefined });
    bed.hosts.set(4317, 'none');
    expect(await runFast(portProblem(setup, 4317))).toStrictEqual({
      kind: 'ok',
      value: 'port 4317: nothing listens',
    });
    bed.hosts.set(4318, '*');
    expect(await runFast(portProblem(setup, 4318))).toStrictEqual({
      kind: 'ok',
      value: 'port 4318 listens beyond loopback: *:4318',
    });
  });
});
