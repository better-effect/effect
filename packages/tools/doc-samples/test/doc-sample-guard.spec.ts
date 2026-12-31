import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';

const GUARD = pathToFileURL(path.resolve(import.meta.dirname, '../src/doc-sample-guard.ts')).href;
const REFUSED = 'doc-sample-guard: network connection refused (';
const REFUSED_EXIT = 97;
const SPAWN_TIMEOUT_MS = 30_000;
const UNREACHABLE = 'http://127.0.0.1:1';

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function guarded(lines: readonly string[]) {
  const folder = mkdtempSync(path.join(tmpdir(), 'doc-sample-guard-'));
  folders.push(folder);
  const file = path.join(folder, 'sample.mjs');
  writeFileSync(file, `${lines.join('\n')}\n`);
  return spawnSync(process.execPath, ['--import', GUARD, file], {
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
}

function expectRefused(lines: readonly string[]): void {
  const child = guarded(lines);
  expect(child.stderr).toContain(REFUSED);
  expect(child.status).toBe(REFUSED_EXIT);
}

describe('doc sample guard: network calls end the process', () => {
  it('[DX-13] fetch ends the process with exit code 97 and the refusal line on stderr', () => {
    const child = guarded([`await fetch('${UNREACHABLE}');`, "console.log('after');"]);
    expect(child.stderr).toContain(REFUSED);
    expect(child.status).toBe(REFUSED_EXIT);
    expect(child.stdout).toBe('');
  });

  it('[DX-14] net.connect ends the process with exit code 97', () => {
    expectRefused(["import net from 'node:net';", "net.connect(1, '127.0.0.1');"]);
  });

  it('[DX-15] a try and catch around the call does not hide it: the process still ends with 97', () => {
    expectRefused([
      "import net from 'node:net';",
      'try {',
      "  net.connect(1, '127.0.0.1');",
      '} catch {',
      "  console.log('caught');",
      '}',
      "console.log('after');",
    ]);
    expectRefused([
      'try {',
      `  await fetch('${UNREACHABLE}');`,
      '} catch {',
      "  console.log('caught');",
      '}',
    ]);
  });

  it('[DX-16] dgram send and dns.lookup end the process with 97', () => {
    expectRefused([
      "import dgram from 'node:dgram';",
      "const socket = dgram.createSocket('udp4');",
      "socket.send(Buffer.from('x'), 1, '127.0.0.1');",
    ]);
    expectRefused(["import dns from 'node:dns';", "dns.lookup('example.invalid', () => {});"]);
  });

  it('[DX-17] a script with no network call prints its text and exits 0, and a server that only listens on loopback is not refused', () => {
    const quiet = guarded(["console.log('hello');"]);
    expect(quiet.stdout).toBe('hello\n');
    expect(quiet.status).toBe(0);
    const server = guarded([
      "import net from 'node:net';",
      'const server = net.createServer();',
      "server.on('listening', () => {",
      "  console.log('listening');",
      '  server.close();',
      '});',
      'server.listen(0);',
    ]);
    expect(server.stderr).not.toContain(REFUSED);
    expect(server.stdout).toBe('listening\n');
    expect(server.status).toBe(0);
  });

  it('[DX-18] new WebSocket ends the process with exit code 97', () => {
    expectRefused(["new WebSocket('ws://127.0.0.1:1');"]);
  });
});
