# System change

a change that breaks a push gate that checks it has the label `system-change`. RED commits its specs locally and does not push. GREEN carries RED's commits unchanged, adds the code and pushes once. A fresh RED reviewer writes `RED-SHA` ("carry a test repair"). No gate is skipped. Detail: `ai-sdlc/common-knowledge/pipeline/test-repair.md`.
