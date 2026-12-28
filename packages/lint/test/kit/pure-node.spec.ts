import { describe, expect, it } from '@rstest/core';
import { isPureNodeCall, PURE_NODE_MODULES } from '../../src/kit/pure-node.ts';

describe('the pure list of node modules', () => {
  it('[IOO-14][regression] the seed list holds node:path and only whole node: modules', () => {
    expect(PURE_NODE_MODULES).toContain('node:path');
    expect(PURE_NODE_MODULES.every((module) => module.startsWith('node:'))).toBe(true);
    expect(PURE_NODE_MODULES.every((module) => !module.includes('/'))).toBe(true);
  });

  it('[IOO-14] a call whose module is on the list is pure, with a name or a subpath', () => {
    expect(isPureNodeCall('join', 'node:path')).toBe(true);
    expect(isPureNodeCall('path', 'node:path')).toBe(true);
    expect(isPureNodeCall('posix', 'node:path/posix')).toBe(true);
  });

  it('[IOO-14] a node: module that is not on the list is no pure call', () => {
    expect(isPureNodeCall('readFileSync', 'node:fs')).toBe(false);
    expect(isPureNodeCall('readFile', 'node:fs/promises')).toBe(false);
    expect(isPureNodeCall('execSync', 'node:child_process')).toBe(false);
  });

  it('[IOO-14] a specifier that is not a node: specifier is no pure call, also when it looks like one', () => {
    expect(isPureNodeCall('join', 'path')).toBe(false);
    expect(isPureNodeCall('join', 'node:pathology')).toBe(false);
    expect(isPureNodeCall('join', 'my-node:path')).toBe(false);
    expect(isPureNodeCall('parse', 'yaml')).toBe(false);
    expect(isPureNodeCall('shape', './shape.ts')).toBe(false);
    expect(isPureNodeCall('join', '')).toBe(false);
  });
});
