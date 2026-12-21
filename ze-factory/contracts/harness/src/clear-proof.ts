import type { ClearProof, ClearScreen, ClearVerdict } from './contract.ts';
import { plainText } from './shared.ts';

export const markerClearProof: ClearProof = (input: ClearScreen): ClearVerdict => {
  if (input.marker === '' || plainText(input.screen).trim() === '') return 'unknown';
  return input.screen.includes(input.marker) ? 'not-cleared' : 'cleared';
};
