---
'@better-effect/lint': patch
---

The types of a catalogue row and of a mapping entry now live in two leaf modules, so the lint package has no import cycle between its types and its values. The three exported type names follow the `ID` casing of DL-308: `RuleID`, `GroupID` and `GeneratedModuleID`. The option `minMs` of the rule `no-suspicious-duration` is now `minimum`: change it in a config that sets it. The public exports of the changed files now have doc comments.
