import { runTool } from '@better-effect/tools-entry';
import { checkCleanRoom } from './clean-room.ts';
import { EXIT_CODES } from './errors.ts';

runTool(checkCleanRoom, EXIT_CODES);
