---
'@better-effect/lint': patch
'@better-effect/cli': patch
---

Capitalise the initialisms ID and JSON in six public names. Breaking: `RuleId` is now `RuleID`, `GroupId` is now `GroupID`, `GeneratedModuleId` is now `GeneratedModuleID`, `ProjectInfo.packageJson` is now `packageJSON`, `DependencyPlan.packageJsonPath` is now `packageJSONPath`, and `TestRewrite.testId` is now `testID`, including `testsRewritten[].testID` in the JSON report.
