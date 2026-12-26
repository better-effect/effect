import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const ASK =
  "process.stdout.write(String(require('nx/src/daemon/client/client').daemonClient.enabled()))";
const DECIDES: readonly string[] = ['NX_DAEMON', 'CI', 'NODE_OPTIONS'];

function daemonWith(over: Readonly<Record<string, string>>): string {
  const own = Object.entries(process.env).filter(([name]) => !DECIDES.includes(name));
  return execFileSync(process.execPath, ['-e', ASK], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...Object.fromEntries(own), ...over },
  });
}

describe('nx daemon off: unit tests generated from this BDD description: Given that the daemon of Nx hashes a task from file events that can come late or never, When Nx starts in this repository, Then it uses no daemon by default and with NX_DAEMON=false, so each start reads the files again and an old test result is no cache hit, and only an explicit NX_DAEMON=true turns the daemon on', () => {
  it('[NDO-01] nx.json turns the daemon off (valid)', () => {
    const text = readFileSync(path.join(REPO_ROOT, 'nx.json'), 'utf8');
    expect(JSON.parse(text)).toMatchObject({ useDaemonProcess: false });
  });

  it('[NDO-02] the installed Nx starts no daemon when the environment says nothing (valid)', () => {
    expect(daemonWith({})).toBe('false');
  });

  it('[NDO-03] the variable that the runner sets keeps the daemon off (valid)', () => {
    expect(daemonWith({ NX_DAEMON: 'false' })).toBe('false');
  });

  it('[NDO-04] an explicit NX_DAEMON=true still wins over nx.json, so no script may set it (exceptional)', () => {
    expect(daemonWith({ NX_DAEMON: 'true' })).toBe('true');
  });
});
