import { CORE_CODES } from '@better-effect/zf-model';
import { KIT_INSTANCE } from '@better-effect/zf-session-host-contract/testkit';
import type { HostKit } from '@better-effect/zf-session-host-contract/testkit';
import { fakeSessionHost } from '../../src/fake-session-host.ts';

export function fakeHostKit(): HostKit {
  return {
    id: 'fake',
    world: () => {
      const host = fakeSessionHost({ instance: KIT_INSTANCE });
      return {
        host,
        addForeign: (name, labels) => {
          host.addForeign(name);
          if (labels !== undefined) Object.assign(host.labelsOf(name) ?? {}, labels);
        },
        snapshotOf: host.snapshotOf,
        breakHost: (kind) => {
          host.failAll(kind === 'transport' ? CORE_CODES.noAnswer : CORE_CODES.badJson);
        },
      };
    },
    missing: () => {
      const host = fakeSessionHost();
      host.failAll(CORE_CODES.notInstalled);
      return host;
    },
  };
}
