import { run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  envSet,
  envUnset,
  mergeFile,
  mergeIfPresent,
  nestedHas,
  nestedSet,
  nestedUnset,
  parseLine,
  priorHomeOf,
} from '../src/otel/index.ts';
import type { Doc, Prior, SetupError } from '../src/otel/index.ts';
import { fakeTarget } from '../src/testkit/fake-otel.ts';
import { memorySetup } from '../src/testkit/memory-system.ts';

const PI = '/home/kit/.pi/settings.json';
const PO = '/home/kit/.po/settings.json';
const PI_SEED = '{\n  "env": {\n    "FAKE_OTEL_ENABLED": "0"\n  }\n}\n';
const PO_SEED = '{\n  "theme": "dark"\n}\n';
const PRIOR = '/home/kit/.better-effect/otel/prior.json';
const WANT = { SHARED_KEY: '1' };

function docOf(text: string | undefined): Doc {
  const parsed = parseLine(text ?? '{}');
  return isRecord(parsed) ? parsed : {};
}

async function steps(...each: readonly Op<void, SetupError>[]): Promise<void> {
  for (const step of each) expect((await run(step)).kind).toBe('ok');
}

describe('prior sections: unit tests generated from this BDD description: Given the env and nested merge helpers of the harness contract and one prior file shared by several targets, When two targets that set the same key enable and disable in a crossed order, a prior file written under the old fixed keys is read, or a prior section is missing, Then each target gets its own seeded file back byte for byte (PRS-01), each target keeps its prior under its own section named by the target id and the file path (PRS-02), a prior written with the old keys is still used to give the values back and is not copied to a new section (PRS-03), the nested helpers set, check and give back one key of a group under their own section (PRS-04), and a disable without any prior removes only the keys that the enable set (PRS-05)', () => {
  it('[PRS-01] enable A, enable B, disable B, disable A on one prior file gives both files back byte for byte (valid)', async () => {
    const bed = memorySetup({ [PI]: PI_SEED, [PO]: PO_SEED });
    const po = fakeTarget('po', 'Po');
    const pi = fakeTarget('pi', 'Pi');
    await steps(po.enable(bed.setup), pi.enable(bed.setup));
    expect(bed.files.get(PI)).not.toBe(PI_SEED);
    expect(bed.files.get(PO)).not.toBe(PO_SEED);
    await steps(pi.disable(bed.setup), po.disable(bed.setup));
    expect(bed.files.get(PI)).toBe(PI_SEED);
    expect(bed.files.get(PO)).toBe(PO_SEED);
  });

  it('[PRS-02] the prior file holds one section per target and file, and two files of one target get two sections (valid)', async () => {
    const bed = memorySetup({ [PI]: PI_SEED, [PO]: PO_SEED });
    await steps(fakeTarget('po', 'Po').enable(bed.setup), fakeTarget('pi', 'Pi').enable(bed.setup));
    const prior = docOf(bed.files.get(PRIOR));
    expect(Object.keys(prior).toSorted()).toStrictEqual([
      `pi@${PI}`,
      `pi@${PI}.env`,
      `po@${PO}`,
      `po@${PO}.env`,
    ]);
    expect(priorHomeOf('pi', '/a', undefined).section).not.toBe(
      priorHomeOf('pi', '/b', undefined).section,
    );
    expect(priorHomeOf('pi', '/a', 'old')).toStrictEqual({ section: 'pi@/a', legacy: 'old' });
  });

  it('[PRS-03] a prior written under the old fixed keys gives the values back, and a second enable does not copy the enabled values to a new section (valid, exceptional)', async () => {
    const file = '/home/kit/.claude/settings.json';
    const home = priorHomeOf('claude', file, 'claude');
    const enabled = '{\n  "env": {\n    "SHARED_KEY": "1",\n    "OTHER": "x"\n  }\n}\n';
    const legacy = {
      claude: { env: { had: true, value: { OTHER: 'x' } } },
      'claude.env': { SHARED_KEY: { had: true, value: '0' } },
    };
    const bed = memorySetup({ [file]: enabled, [PRIOR]: JSON.stringify(legacy) });
    const set = (doc: Doc, prior: Prior): void => {
      envSet(doc, prior, WANT, home);
    };
    const unset = (doc: Doc, prior: Prior): void => {
      envUnset(doc, prior, WANT, home);
    };
    await run(mergeFile(bed.setup, file, set, 'env'));
    expect(docOf(bed.files.get(PRIOR))).toStrictEqual(legacy);
    await run(mergeIfPresent(bed.setup, file, unset, 'removed env'));
    expect(docOf(bed.files.get(file))).toStrictEqual({
      env: { SHARED_KEY: '0', OTHER: 'x' },
    });
  });

  it('[PRS-04] the nested helpers set one key of a group, find it, and give back the group as it was, also from the old keys (valid, exceptional)', async () => {
    const file = '/home/kit/.config/kit/config.json';
    const home = priorHomeOf('kit', file, 'kit');
    const seed = '{\n  "experimental": {\n    "other": 1\n  }\n}\n';
    const bed = memorySetup({ [file]: seed });
    const set = (doc: Doc, prior: Prior): void => {
      nestedSet(doc, prior, home, 'experimental', 'flag', true);
    };
    const unset = (doc: Doc, prior: Prior): void => {
      nestedUnset(doc, prior, home, 'experimental', 'flag', true);
    };
    await run(mergeFile(bed.setup, file, set, 'flag'));
    expect(docOf(bed.files.get(file))).toStrictEqual({
      experimental: { other: 1, flag: true },
    });
    expect(nestedHas(docOf(bed.files.get(file)), 'experimental', 'flag', true)).toBe(true);
    expect(nestedHas({ experimental: { flag: false } }, 'experimental', 'flag', true)).toBe(false);
    expect(nestedHas({}, 'experimental', 'flag', true)).toBe(false);
    await run(mergeIfPresent(bed.setup, file, unset, 'removed flag'));
    expect(bed.files.get(file)).toBe(seed);
    const blank = memorySetup({ [file]: '{}\n' });
    await run(mergeFile(blank.setup, file, set, 'flag'));
    await run(mergeIfPresent(blank.setup, file, unset, 'removed flag'));
    expect(docOf(blank.files.get(file))).toStrictEqual({});
  });

  it('[PRS-05] a disable without a prior removes the keys that the enable set and keeps the other keys (invalid, exceptional)', async () => {
    const file = '/home/kit/.pi/settings.json';
    const home = priorHomeOf('pi', file, undefined);
    const bed = memorySetup({
      [file]: '{\n  "env": {\n    "SHARED_KEY": "1",\n    "KEEP": "y"\n  }\n}\n',
    });
    const unset = (doc: Doc, prior: Prior): void => {
      envUnset(doc, prior, WANT, home);
    };
    await run(mergeIfPresent(bed.setup, file, unset, 'removed env'));
    expect(docOf(bed.files.get(file))).toStrictEqual({ env: { KEEP: 'y' } });
    const changed = memorySetup({ [file]: '{\n  "env": {\n    "SHARED_KEY": "2"\n  }\n}\n' });
    await run(mergeIfPresent(changed.setup, file, unset, 'removed env'));
    expect(docOf(changed.files.get(file))).toStrictEqual({ env: { SHARED_KEY: '2' } });
  });
});
