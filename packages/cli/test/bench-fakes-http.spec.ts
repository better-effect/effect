import { causeOf, op, run } from '@better-effect/core';
import { Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { startFakeUpstreams } from '../src/bench/fakes-http.ts';

const NO_TCP_ADDRESS = 'the fake upstream server has no TCP address';
const PIPE_PATH = '/tmp/fake-upstream.sock';

const isAddressInfo = (value: unknown): value is AddressInfo =>
  typeof value === 'object' && value !== null && 'port' in value && typeof value.port === 'number';

afterEach(() => {
  rs.restoreAllMocks();
});

describe('[bench/fakes-http]', () => {
  it('[FH-01] [regression] the fake upstream resolves with its URL and answers a request', async () => {
    await using upstreams = await startFakeUpstreams(1);
    const response = await fetch(upstreams.url);
    expect(await response.text()).toBe('{"ok":true}');
  });

  it('[FH-02] a server with no TCP address makes the start reject with a TypeError', async () => {
    for (const pretended of [PIPE_PATH, null]) {
      rs.spyOn(Server.prototype, 'address').mockReturnValueOnce(pretended);
      const started = await run(op('startUpstreams')(async () => startFakeUpstreams(1)));
      if (started.kind === 'ok') await started.value[Symbol.asyncDispose]();
      expect(started.kind === 'ok').toBe(false);
      expect(started.kind === 'ok' ? undefined : causeOf(started)).toBeInstanceOf(TypeError);
      expect(started.kind === 'ok' ? undefined : String(causeOf(started))).toContain(
        NO_TCP_ADDRESS,
      );
      rs.restoreAllMocks();
    }
  });

  it('[FH-03] the server is closed after that rejection', async () => {
    const ports: number[] = [];
    rs.spyOn(Server.prototype, 'address').mockImplementationOnce(function (this: Server) {
      const real = this.address();
      if (isAddressInfo(real)) ports.push(real.port);
      return PIPE_PATH;
    });
    const started = await run(op('startUpstreams')(async () => startFakeUpstreams(1)));
    if (started.kind === 'ok') await started.value[Symbol.asyncDispose]();
    expect(started.kind === 'ok').toBe(false);
    expect(ports).toHaveLength(1);
    const reached = await run(
      op('reachUpstream')(async (ctx) =>
        fetch(`http://127.0.0.1:${String(ports[0])}`, { signal: ctx.signal }),
      ),
    );
    expect(reached.kind === 'ok').toBe(false);
  });
});
