import { describe, expect, it } from '@rstest/core';
import { markerClearProof } from '../src/index.ts';

const MARKER = 'Work order octo/mbp/mbp-worker-1@20261218T100000Z';
const ESCAPE = String.fromCodePoint(27);

describe('clear proof: unit tests generated from this BDD description: Given the screen of a session after the clear command and the words that the earlier task left in it, When the plugin judges the screen, Then a screen with content and without the words is cleared (HCP-01), a screen that still holds the words is not cleared (HCP-02), and a blank screen, a screen of control codes only and a blank marker give no proof (HCP-03)', () => {
  it('[HCP-01] a banner screen without the marker is cleared, also when the words of the model are on it (valid)', () => {
    expect(markerClearProof({ screen: 'ready for input', marker: MARKER })).toBe('cleared');
    expect(markerClearProof({ screen: 'model claude-sonnet-5-5\n> ', marker: 'Work order ' })).toBe(
      'cleared',
    );
  });

  it('[HCP-02] a screen that still holds the marker, in any place, is not cleared (invalid)', () => {
    expect(markerClearProof({ screen: `${MARKER}\n> `, marker: MARKER })).toBe('not-cleared');
    expect(
      markerClearProof({ screen: `ready\n> read the file. ${MARKER}: go`, marker: MARKER }),
    ).toBe('not-cleared');
    expect(markerClearProof({ screen: 'Work order x', marker: 'Work order ' })).toBe('not-cleared');
  });

  it('[HCP-03] a blank screen, a screen of control codes only and a blank marker give no proof (exceptional)', () => {
    expect(markerClearProof({ screen: '', marker: MARKER })).toBe('unknown');
    expect(markerClearProof({ screen: ' \n\t\r\n ', marker: MARKER })).toBe('unknown');
    expect(markerClearProof({ screen: `${ESCAPE}[2J${ESCAPE}[H\r`, marker: MARKER })).toBe(
      'unknown',
    );
    expect(markerClearProof({ screen: 'ready for input', marker: '' })).toBe('unknown');
  });
});
