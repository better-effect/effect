# Tool move

When a tool moves into `packages/tools/<tool>` (DL-322), its own issue updates the frozen specs that run or import it in its RED commit. GREEN moves the source. A separate split issue only splits the updated specs. No compatibility wrapper stays at the old path (DL-180).
