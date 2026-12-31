import { AsyncLocalStorage } from 'node:async_hooks';
import type { Frame, FrameStore } from './frames.ts';

export function frameStore(): FrameStore {
  const store = new AsyncLocalStorage<Frame>();
  return {
    current: () => store.getStore(),
    run: (frame, work) => store.run(frame, work),
  };
}
