import { runTool } from '@better-effect/tools-entry';
import { checkBehaviourCoverage } from './behaviour-coverage.ts';
import { EXIT_CODES } from './errors.ts';

runTool(checkBehaviourCoverage, EXIT_CODES);
