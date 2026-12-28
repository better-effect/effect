import { runTool } from '@better-effect/tools-entry';
import { checkBannedWords } from './banned-words.ts';
import { EXIT_CODES } from './errors.ts';

runTool(checkBannedWords, EXIT_CODES);
