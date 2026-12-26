export { compileSpecs } from './airlocks/compile-specs.ts';
export type { CompileRequest, CreateProgram, SpecDiagnostic } from './airlocks/compile-specs.ts';
export { EXIT_DIAGNOSTICS, EXIT_ENVIRONMENT, EXIT_OK, GATE_PARTS, main } from './api-spec-types.ts';
export type { GateParts } from './api-spec-types.ts';
export { ApiSpecTypesError } from './errors.ts';
export { NODE_SETUP, WORKERS_SETUP, setupOf } from './setups.ts';
export type { CompilerSetup } from './setups.ts';
