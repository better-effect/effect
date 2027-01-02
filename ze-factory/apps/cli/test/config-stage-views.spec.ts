import { describe, expect, it } from '@rstest/core';
import { stageViewsIn } from '../src/cli-config-stage-views.ts';

describe('config key stageViews: unit tests generated from this BDD description: Given the config file of the runner, When the key stageViews is read, Then a whole number is the count of labels that one pass repairs, 0 is no cap, a file with no key gives nothing, and another value is a problem that names the key', () => {
  it('[CSV-01] a number and 0 are taken (valid)', () => {
    const problems: string[] = [];
    expect(stageViewsIn({ stageViews: { perPass: 9 } }, problems)).toStrictEqual({
      stageViews: { perPass: 9 },
    });
    expect(stageViewsIn({ stageViews: { perPass: 0 } }, problems)).toStrictEqual({
      stageViews: { perPass: 0 },
    });
    expect(problems).toStrictEqual([]);
  });

  it('[CSV-02] a word, a part of a number and a number below 0 are problems (invalid)', () => {
    for (const perPass of ['all', 1.5, -1]) {
      const problems: string[] = [];
      expect(stageViewsIn({ stageViews: { perPass } }, problems)).toStrictEqual({
        stageViews: { perPass: 5 },
      });
      expect(problems).toStrictEqual(['stageViews.perPass']);
    }
  });

  it('[CSV-03] a file with no key gives nothing, and an empty section gives the default (exceptional)', () => {
    const problems: string[] = [];
    expect(stageViewsIn({}, problems)).toStrictEqual({});
    expect(stageViewsIn({ stageViews: {} }, problems)).toStrictEqual({
      stageViews: { perPass: 5 },
    });
    expect(problems).toStrictEqual([]);
  });
});
