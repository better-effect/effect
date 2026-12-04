// The entry of the clock migration: layer planning and use rewriting behind one import.
export type { ClockContext } from './clock-context.ts';
export {
  FAKE_CLOCK_NAME,
  clockEffectLayerPlan,
  clockLayerPlan,
  isClockEffectLayerCall,
  isClockEffectLayerPart,
  isClockLayerCall,
  isTestClockLayerCall,
  singleFakeClockName,
  testClockLayerPlan,
} from './clock-layer.ts';
export { isMoverCall, planMovers, provideClockPlan } from './clock-use.ts';
