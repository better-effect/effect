---
'@better-effect/lint': patch
---

The types of a catalogue row and of a mapping entry now live in two leaf modules, so the lint package has no import cycle between its types and its values. The exports keep their names.
