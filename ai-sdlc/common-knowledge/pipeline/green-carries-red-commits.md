# GREEN carries RED commits

When a finished local RED repair cannot be pushed only because of conflicts in GREEN-owned (not frozen) files, GREEN takes RED's commits onto the PR branch unchanged, resolves the conflicts in its own files, asks for the push (the runner runs the gates) and hands off to RED review ("carry a test repair"). A fresh RED reviewer from another vendor checks that the frozen paths equal RED's commits and writes the new `RED-SHA` ("write the test verdict", "freeze the tests") before code review. GREEN never edits a frozen path.
