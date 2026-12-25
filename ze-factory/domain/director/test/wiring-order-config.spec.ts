import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FROZEN_PATHS } from '@better-effect/zf-model';
import { orderConfigOf } from '../src/wiring-order-tuning.ts';
import { testDeps } from './support/context.ts';

describe('order config of the wiring: unit tests generated from this BDD description: Given the plan of a start with its config, When the wiring builds the prepare context and the request context of an order, Then both get the room prepare stages, the frozen path patterns, the plan-base command and the order speed of the config, an absent order speed is left out, the session check reaches the order only with its switch on, and the top models reach it only when the vendor policy holds them', () => {
  it('[ADOC-01] the frozen path patterns and the room prepare stages come from the config as written (valid)', () => {
    const { plan } = testDeps();
    const config = { ...plan.config, frozenPaths: ['^only/'], roomPrepareStages: [] };
    const got = orderConfigOf({ plan: { ...plan, config } });
    expect(got.frozenPaths).toStrictEqual(['^only/']);
    expect(got.roomPrepareStages).toStrictEqual([]);
    expect(got.planBase).toStrictEqual(plan.config.planBase);
  });

  it('[ADOC-02] the default config gives the default frozen path patterns (valid)', () => {
    const { plan } = testDeps();
    expect(orderConfigOf({ plan }).frozenPaths).toStrictEqual(DEFAULT_FROZEN_PATHS);
  });

  it('[ADOC-03] a config with no order speed leaves the key out, and one with it keeps it (exceptional, invalid)', () => {
    const { plan } = testDeps();
    const bare = { ...plan.config };
    delete bare.orderSpeed;
    expect('orderSpeed' in orderConfigOf({ plan: { ...plan, config: bare } })).toBe(false);
    const speed = { nextQuestionCacheMs: 0, upfrontScratch: false };
    const fast = { ...plan.config, orderSpeed: speed };
    expect(orderConfigOf({ plan: { ...plan, config: fast } }).orderSpeed).toStrictEqual(speed);
  });

  it('[ADOC-04] the session check is named only when its switch is on (valid, invalid)', () => {
    const { plan } = testDeps();
    const got = (enabled: boolean): object =>
      orderConfigOf({
        plan: {
          ...plan,
          config: { ...plan.config, sessionChecks: { enabled, width: 2, command: ['node'] } },
        },
      });
    expect(got(true)).toHaveProperty('sessionCheckCommand', ['node']);
    expect(got(false)).not.toHaveProperty('sessionCheckCommand');
    expect(orderConfigOf({ plan })).not.toHaveProperty('sessionCheckCommand');
  });

  it('[ADOC-05] the top models of the vendor policy reach the order, and a policy with none leaves the key out (valid, invalid)', () => {
    const { plan } = testDeps();
    const vendorPolicy = { ...plan.vendorPolicy, topModels: ['opus'] };
    expect(orderConfigOf({ plan: { ...plan, vendorPolicy } }).topModels).toStrictEqual(['opus']);
    expect(orderConfigOf({ plan })).not.toHaveProperty('topModels');
  });
});
