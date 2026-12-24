# Failed reads

## A failed read is no empty result

- A read has one of three results: a value, an empty result, or a failure.
- An empty result comes only from a read that succeeded: exit 0, the output form of the action, and every page read. An empty list from such a read is a fact. It can clear a blocker.
- A failed read gives no value and no empty result. Its result is "unknown".
- When a read of pages fails on any page, also the last one, the whole read failed. Drop the pages that it printed before the failure. Do not use them as a partial list.
- An unknown result never clears a blocker, never makes an item pickable, and never permits a claim, a push, a hand-off, a close or a release.

## Ownership before each write

- The runner checks its ownership before each write on an item. A worker session does no such write.
- A write needs no ownership when the run holds no claim on the item: the first claim marker, and each step of an observer (the sweep, the triage, the watch, the heal pass, the question desk).

## Samples

- The dependency read of issue 42 succeeds and prints nothing. The list is empty. No open issue blocks 42.
- The dependency read of issue 42 prints page 1, then fails on page 2 with a 502. The read failed. The blocker list is unknown. Issue 42 is not pickable in this run, and the run takes the next line.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
