Feature: codemod tells a file that imports a service class how to read its static layers and its type-only imports (T-1310, router upgrade T-852)
  As the migration CLI
  I want each file that imports a service class (a class that extends Context.Service, Context.Tag or Context.Reference) to know which static layers it reads
  So that migrate-services rewrites `Delivery.alb` to the exported constant `deliveryAlb` in the importing file and makes the class import a type import

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And delivery.ts exports the service class Delivery with the static layer alb (an initialiser `Layer.sync(this, ...)`)
    And config.ts exports the service class RouterConfig with an empty body
    And hintRuleOptions returns a map from a file to its options per rule name (without plugin prefix)

  @T-1310
  Scenario: a file that reads a static layer of an imported service class gets both hints
    Given handler.ts imports Delivery and RouterConfig and reads Delivery.alb
    When the hint options are built
    Then handler.ts has migrate-services { staticLayerImports: ["Delivery.alb:Delivery"], serviceImports: ["Delivery", "RouterConfig"] }
    And delivery.ts and config.ts have no option

  @T-1310
  Scenario: a renamed import gives the alias as the local name and the class name after the colon
    Given handler.ts writes import { Delivery as Post } and reads Post.alb
    When the hint options are built
    Then handler.ts has migrate-services { staticLayerImports: ["Post.alb:Delivery"], serviceImports: ["Post"] }

  @T-1310
  Scenario: a class that is re-exported by an index module is found through it
    Given index.ts writes export { Delivery } from './delivery.ts' and handler.ts imports Delivery from './index.ts'
    When the hint options are built
    Then handler.ts has migrate-services { staticLayerImports: ["Delivery.alb:Delivery"], serviceImports: ["Delivery"] }

  @T-1310
  Scenario: a class with a member that is not a static layer lists no static
    Given Clockwork has the static member zero = 0 and handler.ts reads Clockwork.zero
    When the hint options are built
    Then handler.ts has migrate-services { serviceImports: ["Clockwork"] } and no staticLayerImports

  @T-1310
  Scenario: an older Context.Tag class and a Context.Reference class count as service classes
    Given db.ts exports a class that extends Context.Tag('Db')<Db, Shape>() and level.ts one that extends Context.Reference
    When handler.ts imports both
    Then handler.ts has serviceImports with both local names

  @T-1310
  Scenario: nothing is hinted for a type import, a function import, a non-relative import, a namespace import or an unlisted member
    Given handler.ts writes import type { Delivery }, import { makeRequest }, import { Layer } from 'effect', import * as D and reads Delivery.other
    When the hint options are built
    Then handler.ts has no migrate-services option for them, and a service import still lists no static for the member that is not a static layer

  @T-1310
  Scenario: an unparsable importer gives no hint and nothing is thrown (exceptional)
    Given handler.ts has a syntax error
    When the hint options are built
    Then handler.ts has no option and nothing is thrown

  @T-1310 @e2e:router/src/handler.ts:151
  Scenario: the codemod rewrites the importing file and the class file together
    Given a real project with delivery.ts (Delivery with the static layer alb) and handler.ts that merges Delivery.alb with Layer.mergeAll
    When the codemod runs over both files
    Then delivery.ts holds the interface Delivery and the exported constant deliveryAlb
    And handler.ts imports deliveryAlb and Delivery as a type, reads deliveryAlb and no longer mentions Delivery.alb

  @T-1350 @e2e:router/src/handler.ts:167
  Scenario: the constant import is added when another rule rewrote the import block in the same pass
    Given handler.ts has an Effect.gen that reads yield* RouterConfig and a default parameter Delivery.alb, after the import of Delivery
    When the codemod runs over delivery.ts, config.ts and handler.ts
    Then handler.ts reads deliveryAlb and no longer mentions Delivery.alb
    And the import from delivery.ts lists deliveryAlb
    And a second run changes nothing

Unit tests are generated from this BDD description.
