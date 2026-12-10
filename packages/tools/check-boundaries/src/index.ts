export {
  DEFAULT_RULES_FILE,
  EXIT_ENVIRONMENT,
  EXIT_OK,
  EXIT_VIOLATIONS,
  EXTERNAL_PREFIX,
  WORKSPACE_SCOPE_PREFIX,
  checkEdges,
  checkRuntimeDependencies,
  checkTags,
  main,
  parseGraph,
  parseRules,
} from './check-boundaries.ts';
export type {
  BoundaryRule,
  DependencyEdge,
  ProjectNode,
  WorkspaceGraph,
} from './check-boundaries.ts';
export { BoundaryCheckError } from './errors.ts';
