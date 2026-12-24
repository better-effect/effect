---
'@better-effect/lint': patch
'@better-effect/cli': patch
---

Breaking: `FixMessageFinding.messageId` is now `FixMessageFinding.messageID`, and `SiteDraft.messageId` is now `SiteDraft.messageID`. The old names are gone; no alias stays. ESLint's own `messageId` is unchanged.
