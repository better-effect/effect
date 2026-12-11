import { isFunction, propertyOf } from './guards.ts';
import { DEFAULT_CLOCK } from './clock.ts';

interface PlatformScheduler {
  yield: () => Promise<void>;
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
  await DEFAULT_CLOCK.sleep(0);
}
