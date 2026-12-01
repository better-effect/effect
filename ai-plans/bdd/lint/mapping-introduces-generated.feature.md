Feature: Mapping rows list the generated helpers their fixers emit (T-1191)
  As a migration report reader
  I want every generated helper named in the rows that emit it
  So that the report counts generated targets correctly

  [T-1191] Scenario: every generated name is introduced by a row
  [T-1191] Scenario: the rows whose fixer emits a generated helper list it
  [T-1191] Scenario: a row that emits no generated helper introduces none (invalid input)
  [T-1191] Scenario: the site-key table does not carry a second list of generated names (exceptional)
  [T-1191] Scenario: report counts the generated helpers of the rows that emit them (cli upgrade spec)
