import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { reportsOfRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const RULE = 'no-reflect-get';
const PORT_FILE = 'ze-factory/contracts/ports/src/sample.ts';
const RUN_TOOL_FILE = 'packages/tools/entry/src/run-tool.ts';
const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');

const reportsOn = (code: string) => reportsOfRule(RULE, code, PORT_FILE);

describe('[no-reflect-get] Reflect.get on a value whose type can be stated', () => {
  it('[NRG-01] a read of a port member by name and a read through Object() are reported', () => {
    const code = [
      "const at: unknown = Reflect.get(port, 'heldAt');",
      "const command: unknown = Reflect.get(Object(options), 'command');",
    ].join('\n');
    expect(reportsOn(code)).toStrictEqual([
      ['reflectGet', 1, 21],
      ['reflectGet', 2, 26],
    ]);
  });

  it('[NRG-02] each other spelling of the global call is reported once', () => {
    const spellings = [
      "globalThis.Reflect.get(port, 'heldAt');",
      "Reflect?.get(port, 'heldAt');",
      "Reflect.get?.(port, 'heldAt');",
      "Reflect['get'](port, 'heldAt');",
    ];
    for (const code of spellings) {
      expect(reportsOn(code), code).toStrictEqual([['reflectGet', 1, 1]]);
    }
  });

  it('[NRG-03] the typed forms, the platform reads, a local Reflect and a string are silent', () => {
    const forms = [
      'const at = port.heldAt?.(issue);',
      "const command = propertyOf(options, 'command', isString);",
      'const member: unknown = Reflect.get(target, key, receiver);',
      "const mapGet: unknown = Reflect.get(Map.prototype, 'get');",
      "Reflect.get(Object, 'is');",
      "Reflect.get(JSON, 'stringify');",
      'Reflect.get(...args);',
      "function read(Reflect: Reader) { return Reflect.get(port, 'heldAt'); }",
      'const template = "Reflect.get(port, \'heldAt\')";',
    ];
    for (const code of forms) {
      expect(reportsOn(code), code).toStrictEqual([]);
    }
  });

  it('[NRG-04] a local value with the name of a platform object is reported', () => {
    const code = ['const Map = readMap();', "Reflect.get(Map, 'size');"].join('\n');
    expect(reportsOn(code)).toStrictEqual([['reflectGet', 2, 1]]);
  });

  it('[NRG-05] the source of runTool, whose project denies warnings, holds no reported call', () => {
    const source = readFileSync(path.join(REPO_ROOT, RUN_TOOL_FILE), 'utf8');
    expect(reportsOfRule(RULE, source, RUN_TOOL_FILE)).toStrictEqual([]);
  });
});
