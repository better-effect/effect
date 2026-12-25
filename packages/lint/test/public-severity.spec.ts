import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ModuleKind, ModuleResolutionKind, createProgram } from 'typescript';

const ENTRY = join(import.meta.dirname, '../src/lint.plugin.ts');

describe('lint public severity type', () => {
  it('[LSV-01] the lint entry exports Severity as its only rule severity type', () => {
    const program = createProgram([ENTRY], {
      module: ModuleKind.NodeNext,
      moduleResolution: ModuleResolutionKind.NodeNext,
      allowImportingTsExtensions: true,
      noEmit: true,
    });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(ENTRY);
    expect(source, 'lint entry source file').toBeDefined();
    const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
    expect(moduleSymbol, 'lint entry module symbol').toBeDefined();
    const names =
      moduleSymbol === undefined
        ? []
        : checker.getExportsOfModule(moduleSymbol).map((symbol) => symbol.getName());
    expect(names).toContain('Severity');
    expect(names).not.toContain('RuleLevel');
  });
});
