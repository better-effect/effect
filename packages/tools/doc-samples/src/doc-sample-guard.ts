import { writeSync } from 'node:fs';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import process from 'node:process';

const STDERR_FD = 2;
const REFUSED_EXIT = 97;
const REFUSED_TEXT = 'doc-sample-guard: network connection refused';

function refuse(what: string): () => never {
  return function refused(): never {
    writeSync(STDERR_FD, `${REFUSED_TEXT} (${what})\n`);
    // eslint-disable-next-line node/no-process-exit -- the refusal must end the process at once, so a catch in the sample cannot hide it
    process.exit(REFUSED_EXIT);
  };
}

function refuseNetwork(): void {
  const replacements: readonly (readonly [object, string, string])[] = [
    [net.Socket.prototype, 'connect', 'net.connect'],
    [dgram.Socket.prototype, 'send', 'dgram.send'],
    [dgram.Socket.prototype, 'connect', 'dgram.connect'],
    [dns, 'lookup', 'dns.lookup'],
    [dns.promises, 'lookup', 'dns.promises.lookup'],
    [globalThis, 'fetch', 'fetch'],
    [globalThis, 'WebSocket', 'WebSocket'],
  ];
  for (const [target, name, what] of replacements) Reflect.set(target, name, refuse(what));
  syncBuiltinESMExports();
}

refuseNetwork();
