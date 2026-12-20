import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { memorySetup } from '@better-effect/zf-harness-contract/testkit';
import { fakeHarness } from '@better-effect/zf-harness-contract/internal/testkit/fake.ts';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { t3Observed, t3TargetFor, t3Want } from '../src/setup-t3.ts';

const SETTINGS = '/home/kit/.t3/userdata/settings.json';
const SEED = '{\n  "theme": "dark"\n}\n';

function entry(id: 'pi' | 'po' | 'pu', env: Record<string, string> | undefined): HarnessTelemetry {
  const { usage } = fakeHarness(id);
  return {
    ...usage,
    provider: env === undefined ? undefined : Object.freeze({ driver: `${id}-driver`, env }),
  };
}

const ENTRIES: readonly HarnessTelemetry[] = [
  entry('po', { PO_OTEL: '1' }),
  entry('pu', undefined),
  entry('pi', { PI_OTEL: '1' }),
];

describe('t3 target: unit tests generated from this BDD description: Given the usage entries of the registered harnesses and the T3 Code settings file, When the T3 target is built from the entries, Then the providers are the entries that carry a provider, in name order, with the driver and the variables that the entry names (T3T-01), the observed text names the providers (T3T-02), enable then check then disable on a settings file gives the file back byte for byte and passes the check with that text (T3T-03), and no entry or no settings file gives the short text, the missing key names and a skip line (T3T-04)', () => {
  it('[T3T-01] the wanted providers are the entries with a provider, in name order, and the observability keys are the three loopback URLs (valid)', () => {
    const want = t3Want(ENTRIES);
    expect(Object.keys(want.providers)).toStrictEqual(['pi', 'po']);
    expect(want.providers['pi']).toStrictEqual({ driver: 'pi-driver', env: { PI_OTEL: '1' } });
    expect(want.observability).toStrictEqual({
      otlpTracesUrl: 'http://127.0.0.1:4318/v1/traces',
      otlpMetricsUrl: 'http://127.0.0.1:4318/v1/metrics',
      otlpLogsUrl: 'http://127.0.0.1:4318/v1/logs',
    });
    expect(Object.isFrozen(want)).toBe(true);
  });

  it('[T3T-02] the observed text lists the providers with a comma and an and, and gives only observability for none (valid, exceptional)', () => {
    expect(t3Observed(ENTRIES)).toBe('observability, pi and po environments');
    expect(t3Observed(ENTRIES.slice(0, 1))).toBe('observability, po environments');
    expect(t3Observed([...ENTRIES, entry('pu', { PU_OTEL: '1' })])).toBe(
      'observability, pi, po and pu environments',
    );
    expect(t3Observed([])).toBe('observability');
    expect(t3Observed(ENTRIES.filter((each) => each.provider === undefined))).toBe('observability');
  });

  it('[T3T-03] enable, check and disable on a settings file pass the check with the observed text and give the file back byte for byte (valid)', async () => {
    const target = t3TargetFor(ENTRIES);
    const bed = memorySetup({ [SETTINGS]: SEED });
    expect(target.id).toBe('t3');
    await run(target.enable(bed.setup));
    expect(bed.files.get(SETTINGS)).not.toBe(SEED);
    bed.lines.length = 0;
    await run(target.check(bed.setup));
    expect(bed.lines).toStrictEqual(['OK   T3 Code (observability, pi and po environments)']);
    await run(target.disable(bed.setup));
    expect(bed.files.get(SETTINGS)).toBe(SEED);
  });

  it('[T3T-04] a missing settings file prints the skip lines, and a settings file without the keys fails the check with the key names (invalid, exceptional)', async () => {
    const target = t3TargetFor(ENTRIES);
    const empty = memorySetup({});
    await run(target.check(empty.setup));
    await run(target.enable(empty.setup));
    expect(empty.lines).toStrictEqual([
      'SKIP T3 Code settings not found',
      `SKIP T3 Code settings not found (${SETTINGS})`,
    ]);
    expect([...empty.files.keys()]).toStrictEqual([]);
    const bare = memorySetup({ [SETTINGS]: SEED });
    await run(target.check(bare.setup));
    expect(bare.lines).toStrictEqual([
      'FAIL T3 Code: missing observability.otlpTracesUrl, observability.otlpMetricsUrl, observability.otlpLogsUrl, providerInstances.pi.environment, providerInstances.po.environment',
    ]);
    const none = memorySetup({ [SETTINGS]: SEED });
    await run(t3TargetFor([]).enable(none.setup));
    await run(t3TargetFor([]).check(none.setup));
    expect(none.lines).toStrictEqual([
      'changed: T3 observability and provider environments (/home/kit/.t3/userdata/settings.json)',
      'OK   T3 Code (observability)',
    ]);
  });
});
