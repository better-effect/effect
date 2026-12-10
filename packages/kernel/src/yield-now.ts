import { isFunction, propertyOf } from './guards.ts';
import { REAL_CLOCK } from './internal/context.ts';

interface PlatformScheduler {
  yield(): Promise<void>;
}

function isPlatformScheduler(value: unknown): value is PlatformScheduler {
  return propertyOf(value, 'yield', isFunction) !== undefined;
}

export async function yieldNow(): Promise<void> {
  const platform: unknown = Reflect.get(globalThis, 'scheduler');
  if (isPlatformScheduler(platform)) {
    await platform.yield();
    return;
  }
  await REAL_CLOCK.sleep(0);
}
