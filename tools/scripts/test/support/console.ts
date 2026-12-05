import { afterEach, beforeEach, rs } from '@rstest/core';

export interface ConsoleCapture {
  readonly logs: string[];
  readonly errors: string[];
}

export function useConsoleCapture(): ConsoleCapture {
  const capture: ConsoleCapture = { logs: [], errors: [] };
  beforeEach(() => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
      capture.logs.push(parts.join(' '));
    });
    rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
      capture.errors.push(parts.join(' '));
    });
  });
  afterEach(() => {
    rs.restoreAllMocks();
  });
  return capture;
}
