<!--
来源：用户提供的《UM Multimedia Manager — Monorepo Architecture & Local-First Implementation Plan》计划书附件（Qoder 会话，2026-10-09）。
源文件：ce712733-37f2-4830-b46b-9334014dda5f.txt，sha256=cc6bb4d1264ad9317ef6821a16c807e229b6544394748783c93067d30b7fbd7c，字节数=40634。
处理方式：正文字节级复制，未经任何编辑或重排（含开头一段来源说明文字）；本注释块为唯一新增内容。
状态：Proposed（原文档自带）；落盘经用户面板确认（2026-10-09，选项「原文落盘 + 来源标注」）。
-->

下面是整合后的完整计划书，可以直接保存为仓库根目录的 `docs/architecture/implementation-plan.md`。已经把版本约束、Monorepo 目录规范、模块隔离、迁移顺序、本地全栈、数据库、平台采集和 MCP 纳入同一份计划，并明确要求先审计、后迁移，暂不考虑 Cloudflare 部署。

UM Multimedia Manager

# UM Multimedia Manager

## Monorepo Architecture & Local-First Implementation Plan

**Document status:** Proposed
**Scope:** Repository audit, monorepo migration, architecture boundaries, version governance, local full-stack implementation
**Deployment strategy:** Local-first
**Cloudflare deployment:** Deferred
**Execution policy:** Audit first, plan second, implement incrementally

---

# 1. Project Objectives

UM Multimedia Manager is a cross-platform media tracking and management system for collecting, organizing, editing, and querying film, television, music, and other supported media records.

The system should allow users to:

* Track media records and user-defined Marks.

* View media in a poster-wall interface.

* Search and filter records using structured metadata.

* Edit metadata manually and preserve user corrections.

* Identify the primary platform associated with a media record.

* Collect metadata from platforms with or without official APIs.

* Maintain multilingual interfaces and localized media metadata.

* Expose selected application capabilities through MCP so AI agents can search, filter, and recommend media based on user-owned data.

* Operate locally before introducing remote hosting or cloud-specific infrastructure.

The initial priority is not to maximize features. It is to establish a maintainable repository structure, explicit module boundaries, reproducible dependency management, and a working local application foundation.

## 1.1 Primary objectives

1. Audit the existing project and preserve its existing behavior.

2. Establish a consistent monorepo structure and workspace conventions.

3. Define dependency direction and enforce internal module isolation.

4. Establish runtime, package-manager, framework, and dependency version constraints.

5. Migrate existing code incrementally without mixing unrelated upgrades.

6. Implement a local backend and persistent database.

7. Build a web management interface.

8. Integrate existing platform adapters into the new architecture.

9. Add MCP after the core application operations and permissions are stable.

## 1.2 Explicit non-goals

The initial implementation must not:

* Deploy to Cloudflare or another cloud provider.

* Prematurely optimize for edge-runtime restrictions.

* Replace the existing extension framework without evidence that replacement is necessary.

* Introduce a large framework stack merely to anticipate future scale.

* Implement a universal web crawler.

* Add distributed infrastructure, multi-tenant authorization, or synchronization protocols without a demonstrated requirement.

* Upgrade every dependency during repository restructuring.

* Perform unrelated UI redesigns or business-feature expansions during migration.

---

# 2. Architecture Principles

## 2.1 Preserve the existing project before improving it

The current project is the source of truth for existing behavior.

Before modifying files, inspect:

* Repository structure and existing entry points.

* Root and nested package manifests.

* Lockfiles and package-manager configuration.

* WXT, Vue, TypeScript, and localization configuration.

* Existing platform adapters and extraction logic.

* Existing data models and persistence mechanisms.

* Build, lint, type-check, and test commands.

* Git history and uncommitted changes.

Do not infer that a feature is unused merely because its implementation is unfamiliar or poorly organized.

## 2.2 Architecture boundaries must have practical meaning

A module boundary should establish at least one meaningful property:

* Independent responsibility.

* Explicit dependency direction.

* Restricted access to implementation details.

* Independently testable behavior.

* A stable contract for other modules.

* Isolation from a specific runtime or framework.

Do not create packages solely to make the directory tree look sophisticated.

## 2.3 Local-first, not cloud-first

The first functional system should run locally and persist data locally.

The design should avoid unnecessary cloud coupling, but it must not turn hypothetical future Cloudflare compatibility into a constraint on every initial implementation decision.

Cloud portability will be assessed after the local domain model, application operations, database boundaries, and API contracts are established.

## 2.4 Prefer explicit dependencies over hidden coupling

Use explicit imports, dependency injection at composition boundaries, and well-defined interfaces where a genuine boundary exists.

Avoid:

* Circular package dependencies.

* Cross-workspace imports through private source paths.

* Runtime-specific globals inside shared domain logic.

* Implicit reliance on package-manager dependency hoisting.

* Global mutable state used to bypass proper ownership.

* Excessive interfaces that merely mirror concrete functions.

* Generic `manager`, `repository`, or `service` layers without a clear responsibility.

Use the simplest structure that preserves the required boundaries.

---

# 3. Initial Repository Audit

## 3.1 Phase 0: Read-only audit

This phase must not modify application code, dependency versions, lockfiles, or repository structure.

Required outputs:

### A. Existing architecture inventory

Document the current:

* Application entry points.

* Browser extension entry points.

* Platform adapters.

* Data models.

* State management.

* Persistence and external API access.

* Localization setup.

* Test and build structure.

### B. Dependency inventory

For each important dependency, record:

* Package name.

* Current declared and resolved version.

* Workspace using it.

* Direct or transitive dependency status.

* Runtime and peer-dependency constraints.

* Whether it is necessary, duplicated, obsolete, or uncertain.

* Evidence supporting any proposed change.

### C. Existing behavior inventory

Identify the existing workflows that must continue to work, especially:

* Extension startup.

* Platform detection.

* Douban extraction.

* Media record creation and updating.

* User Marks.

* Existing persistence or synchronization.

* Localization.

* Build and packaging.

### D. Migration risk report

Identify:

* Files with multiple responsibilities.

* Hidden dependencies between browser and server code.

* Shared state that crosses module boundaries.

* Existing circular dependencies.

* Duplicate models or conflicting media identifiers.

* Unclear ownership of user data and extracted metadata.

* Tests that are absent or insufficient.

### E. Proposed migration mapping

Provide an explicit old-path-to-new-path mapping for existing files.

Do not move the entire repository based on an abstract target diagram.

### Phase 0 completion criteria

The audit is complete only when the proposed directory mapping, dependency direction, package-manager choice, version baseline, migration risks, and verification commands are documented.

No application migration is allowed during this phase.

---

# 4. Monorepo Directory Architecture

## 4.1 Proposed target structure

The following is a target architecture, not an instruction to create every directory immediately.

```
um-multimedia-manager/
├── apps/
│   ├── extension/
│   │   ├── entrypoints/
│   │   ├── components/
│   │   ├── composables/
│   │   └── wxt.config.ts
│   │
│   ├── web/
│   │   ├── app/
│   │   ├── pages/
│   │   ├── components/
│   │   ├── composables/
│   │   └── nuxt.config.ts
│   │
│   └── server/
│       ├── src/
│       └── package.json
│
├── packages/
│   ├── domain/
│   ├── contracts/
│   ├── application/
│   ├── platform-adapters/
│   ├── database/
│   └── ui/
│
├── tooling/
│   ├── typescript/
│   └── scripts/
│
├── docs/
│   ├── architecture/
│   │   ├── implementation-plan.md
│   │   ├── version-policy.md
│   │   ├── dependency-rules.md
│   │   └── data-model.md
│   ├── decisions/
│   └── migration/
│
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── .gitignore
└── README.md
```

Only create a package when actual code and an independently meaningful responsibility justify it.

If a separate server application is not yet justified, do not create an empty `apps/server` package just to reserve a seat at the architecture table.

## 4.2 Workspace responsibilities

### `apps/extension`

Responsible for the browser extension:

* WXT configuration and entry points.

* Browser permissions and lifecycle.

* Content scripts and page integration.

* Extension-specific UI and interactions.

* User-triggered metadata collection.

* Communication with the local backend.

* Extension-specific storage required by browser runtime constraints.

It must not become the owner of the entire media domain or server business logic.

### `apps/web`

Responsible for the web management interface:

* Poster wall.

* Media search and filtering.

* Media detail pages.

* Marks management.

* Manual metadata editing.

* Artwork management.

* Localization and interface preferences.

* User-facing data import and export.

It must not directly access the server's private database implementation.

### `apps/server`

Responsible for local backend composition:

* HTTP API and transport.

* Request parsing and validation.

* Application dependency construction.

* Database initialization and migration execution.

* Runtime configuration.

* Error translation at the transport boundary.

* Local access control and service lifecycle.

The server should not import browser globals, extension entry points, or Vue UI components.

The server framework remains a Phase 3 decision. Select one primary HTTP architecture, such as Nuxt/Nitro server routes or a separate Node.js server using a suitable framework. Do not introduce both without a concrete reason.

### `packages/domain`

Contains framework-independent domain concepts and invariants:

* Media identity.

* Media kind.

* External platform identifiers.

* Media records and metadata concepts.

* User Marks.

* Primary-platform association.

* Metadata provenance.

* Rules for resolving effective metadata.

The domain package must not depend on Vue, Nuxt, WXT, browser APIs, database drivers, or HTTP frameworks.

### `packages/contracts`

Contains stable boundaries between independently executing parts of the system:

* API request and response shapes.

* Application input and output types where sharing is necessary.

* Validation schemas for externally supplied data.

* Error representations suitable for boundary crossing.

* Versioned integration contracts when required.

Contracts must not expose database-specific entities or UI framework internals.

Do not duplicate domain definitions unnecessarily. A contract may reference domain types only if doing so does not leak internal implementation details across the intended boundary.

### `packages/application`

Contains application operations and orchestration:

* Create or update a media record.

* Add, edit, or remove a Mark.

* Search and filter records.

* Resolve effective metadata.

* Apply metadata collected from a platform.

* Import or export records.

* Retrieve recommendations through explicit query operations.

Use explicit ports for capabilities that need replaceable infrastructure, such as persistence, platform metadata retrieval, or artwork storage.

Do not create an interface for every function. Introduce abstractions at real dependency boundaries.

### `packages/platform-adapters`

Contains platform-specific integration logic:

* Platform identification.

* External identifier extraction.

* API clients where permitted.

* Page data extraction.

* DOM-based extraction.

* Platform-specific metadata normalization.

* Platform-specific request and response handling.

Platform adapters should return validated extraction results and must not directly mutate application state or bypass application operations.

### `packages/database`

Contains persistence infrastructure:

* SQLite integration.

* Schema definitions.

* Versioned SQL migrations.

* Query implementations.

* Transaction handling.

* Persistence-specific mapping.

* Database integration tests.

The domain and application layers must not depend on a concrete SQLite driver.

### `packages/ui`

Optional shared UI components.

Create it only after repeated UI patterns and their cross-application requirements are understood. Do not force extension and Nuxt interfaces into a shared component package when their runtime and interaction needs differ.

---

# 5. Dependency Direction and Isolation Rules

## 5.1 Allowed dependency direction

Conceptually:

```
apps/extension ──┐
                 ├──> contracts
apps/web ────────┤
                 └──> application API / HTTP contracts

apps/server ────────> application
                          │
                          ├──> domain
                          ├──> contracts
                          └──> infrastructure through ports

packages/database ───────> application ports / domain mappings
packages/platform-adapters ──> domain / adapter contracts
```

The exact import graph must be established after auditing the existing code.

The diagram describes dependency direction, not permission to make every package depend on every other package.

## 5.2 Mandatory isolation constraints

1. `domain` must remain independent of UI, transport, and persistence frameworks.

2. `contracts` must not import application entry points or infrastructure implementations.

3. `application` must not import `apps/server`, `apps/web`, or `apps/extension`.

4. `database` must not own domain rules or user-facing behavior.

5. `platform-adapters` must not write directly to the database.

6. Extension-only modules must not be imported by server runtime code.

7. Server-only modules must not be imported by browser runtime code.

8. UI packages must not import private implementation files from other applications.

9. Cross-workspace imports must use declared package exports.

10. Circular workspace dependencies are prohibited unless a documented exceptional case is approved.

## 5.3 Enforcing the boundaries

Use the lightest tooling that can reliably enforce the required rules:

* TypeScript project configuration.

* Explicit package exports.

* Workspace dependency declarations.

* Lint rules or import-boundary checks.

* Separate type-check and build commands.

* Tests for application and infrastructure boundaries.

Do not introduce a heavyweight monorepo orchestration system until actual build or dependency-graph complexity justifies it.

---

# 6. Version Constraints and Dependency Governance

## 6.1 General rules

1. Audit current versions before proposing changes.

2. Preserve existing versions during structural migration wherever possible.

3. Do not perform opportunistic upgrades.

4. Do not combine repository migration and unrelated framework upgrades.

5. Verify compatibility using official documentation, release notes, peer dependencies, and actual build results.

6. Do not invent version numbers or claim unverified compatibility.

7. Separate fixed versions, declared ranges, and resolved lockfile versions.

8. Require explicit justification for major-version upgrades.

## 6.2 Runtime and package manager

The repository must explicitly define:

* Required Node.js runtime.

* Package-manager name and version.

* Lockfile format.

* Workspace installation procedure.

* CI installation behavior.

Use `engines.node` and the root `packageManager` field where appropriate.

Add `.nvmrc` or `.node-version` only if needed by the actual development workflow.

CI must use the declared package manager and an immutable or frozen lockfile installation mode.

## 6.3 Lockfile and dependency policy

* Prefer one root lockfile.

* Do not mix npm, pnpm, and Yarn in the same active workspace configuration.

* Do not manually edit the lockfile.

* Do not rely on accidental dependency hoisting.

* Declare direct dependencies in the workspace that imports them.

* Document overrides, resolutions, patches, and exceptional version constraints.

* Avoid globally pinning every dependency to an exact version without considering the maintenance implications.

* Use the lockfile to preserve the resolved dependency graph for reproducible installations.

## 6.4 Compatibility matrix

Maintain a version baseline covering:

| Area              | Required information                                     |
| ----------------- | -------------------------------------------------------- |
| Runtime           | Node.js version and supported range                      |
| Package manager   | Name, version, lockfile                                  |
| Language          | TypeScript version and compiler constraints              |
| Extension         | WXT, Vue, Vue I18n, associated plugins                   |
| Web               | Nuxt, Vue, TypeScript compatibility                      |
| Backend           | Server framework and runtime requirements                |
| Database          | SQLite driver, runtime compatibility, migration strategy |
| Validation        | Selected schema-validation library                       |
| Testing           | Unit-test and browser-test tooling                       |
| MCP               | SDK and transport compatibility when introduced          |
| Workspace tooling | Workspace support and any build orchestration            |

For each entry, record the version, evidence, constraints, affected workspaces, and decision status.

Use `TBD` for unresolved decisions. Do not populate the table with speculative version numbers.

## 6.5 Dependency upgrade procedure

Every intentional upgrade must:

1. State the reason.

2. Identify the affected package and workspaces.

3. Verify official compatibility information.

4. Review breaking changes and peer dependencies.

5. Update manifests and lockfile together.

6. Run relevant installation, type-check, lint, test, and build commands.

7. Record the results and any unresolved risk.

If compatibility cannot be established, stop and report the conflict instead of applying speculative overrides.

## 6.6 Agent restrictions

During the audit and migration, the coding agent must not:

* Upgrade all dependencies as a cleanup operation.

* Replace the package manager without explicit justification.

* Add frameworks or tooling for hypothetical future requirements.

* Modify lockfiles manually.

* Claim tests passed without running them.

* Commit, push, publish, deploy, or delete user data without authorization.

Every intentional version change must report the old version, new version, reason, compatibility evidence, affected workspaces, and verification results.

## 6.7 Cloud compatibility is deferred

Cloudflare Workers, D1, R2, and edge-runtime constraints are outside the initial version baseline.

When cloud deployment becomes an actual task, conduct a separate compatibility review and adjust the architecture only where verified platform constraints require it.

---

# 7. Domain and Data Model

## 7.1 Media identity

The system must distinguish a media record from the external pages or platform records that describe it.

A media record may have:

* An internal stable identifier.

* A media kind.

* One or more external platform identifiers.

* Localized titles and descriptions.

* Artwork references.

* Metadata provenance.

* User-defined Marks.

* A primary-platform association.

Do not use a platform URL or external identifier as the sole identity of a media record. External identifiers are useful references, but platforms can change URLs, expose duplicates, or describe the same work differently.

## 7.2 Metadata provenance

Keep the following concepts separate:

1. Original source data.

2. Normalized metadata.

3. User-provided corrections.

4. Effective metadata displayed by the application.

A field-level provenance model should record, where applicable:

* Source platform or manual entry.

* Source record or URL.

* Extraction method.

* Collection timestamp.

* Confidence or validation status when useful.

* User override status.

Do not build a complicated metadata history engine until real requirements justify it. Start with enough information to preserve manual edits and identify where extracted data originated.

## 7.3 Marks

Marks are user-owned annotations or classifications.

The initial domain design should define:

* Mark identity and display name.

* Mark type or category where needed.

* Association with media records.

* Creation and update semantics.

* Search and filtering behavior.

Avoid encoding Marks as arbitrary booleans scattered across media records. Avoid an elaborate universal tagging ontology unless actual usage demonstrates the need.

## 7.4 Primary platform

The primary platform is a user-facing association, not necessarily the platform that first supplied the metadata.

Keep the following concepts distinct:

* Platform where the media was collected.

* Platforms where the media is available.

* Platform selected by the user as primary.

* Source used for a particular metadata field.

Do not collapse these into one ambiguous `platform` field.

---

# 8. Local Backend and API

## 8.1 Backend architecture decision

Choose between:

* Nuxt/Nitro server routes as the initial backend.

* A separate Node.js backend shared by the extension, web application, and future MCP integration.

Make the choice after auditing existing code and determining whether independent backend execution is necessary.

A separate backend is justified when multiple clients need a stable shared API or the backend needs an independent lifecycle. Otherwise, an additional server application may simply create more configuration to maintain.

Do not run two competing server frameworks without a demonstrated requirement.

## 8.2 API responsibilities

The backend should expose application capabilities, not database implementation details.

Initial API operations should cover:

* Media search and retrieval.

* Media creation and updates.

* Marks management.

* Primary-platform updates.

* Metadata application.

* Artwork references.

* Import and export.

* Health and runtime status where necessary.

Validate external input at the boundary and return predictable error representations.

Avoid exposing raw SQL, database rows, or internal filesystem paths through public API contracts.

## 8.3 Local access and security

Local deployment does not automatically mean safe deployment.

* Bind to loopback by default unless remote access is explicitly required.

* Do not expose an unauthenticated service to the local network by accident.

* Validate request bodies and query parameters.

* Restrict filesystem operations to intended data locations.

* Avoid returning cookies, tokens, or unrelated page data.

* Document any required browser-extension-to-server permissions and origin configuration.

* Keep secrets out of source control and diagnostic logs.

If the service later needs remote access, define an authentication and authorization model before exposing it.

---

# 9. SQLite Persistence

## 9.1 Initial persistence strategy

Use SQLite as the initial local database unless the audit reveals a concrete incompatibility.

Select a driver and data-access approach only after checking:

* Supported Node.js versions.

* Installation behavior on supported development platforms.

* Transaction support.

* TypeScript integration.

* Migration support.

* Testability.

* Compatibility with the intended application packaging model.

Prefer explicit SQL or a lightweight data-access approach when it keeps the data model understandable. An ORM is not mandatory.

## 9.2 Migration requirements

Database schema changes must be versioned and repeatable.

* Store migration scripts in a clearly defined location.

* Track applied migrations.

* Apply migrations transactionally when supported.

* Test both fresh database initialization and upgrades from prior schema versions.

* Preserve user data during upgrades.

* Do not silently delete or recreate databases to resolve schema conflicts.

* Document backup and recovery behavior before introducing destructive operations.

## 9.3 Data integrity

Define appropriate:

* Primary keys.

* Unique constraints for external identifiers where valid.

* Foreign keys.

* Indexes for common queries.

* Transaction boundaries for related updates.

The final schema must follow the actual domain requirements rather than being copied mechanically from an initial conceptual model.

---

# 10. Web Management Interface

## 10.1 Initial capabilities

The Nuxt management interface should provide:

* Poster-wall browsing.

* Search and filtering.

* Media detail views.

* Marks management.

* Manual metadata editing.

* Primary-platform selection.

* Metadata source inspection.

* Artwork display and management.

* Import and export.

* Multilingual interface support.

Implement the core workflows before adding dashboards, advanced analytics, recommendation algorithms, or elaborate personalization.

## 10.2 State ownership

Keep state ownership explicit:

* Domain data belongs to the application and persistence model.

* Server-derived data is fetched through defined API contracts.

* Temporary form state belongs to the relevant UI.

* Display preferences belong to an appropriate user-preference mechanism.

* Extension-specific runtime state stays within the extension unless deliberately shared.

Avoid turning the frontend into a second business-logic implementation.

## 10.3 Localization

Use Vue I18n for interface localization if it remains compatible with the audited stack.

Separate interface translations from localized media metadata.

Do not assume that a translated UI label and a translated media title have the same storage or fallback requirements.

---

# 11. Platform Metadata Collection

## 11.1 Adapter architecture

Platform integration must support multiple extraction strategies without forcing all platforms into one implementation.

Potential strategies include:

1. Official API.

2. Structured metadata such as JSON-LD.

3. Platform-provided embedded page data.

4. DOM extraction.

5. User-assisted extraction or manual input.

The adapter should produce a normalized extraction result. The application layer validates and applies that result according to explicit rules.

## 11.2 Extraction pipeline

The intended flow is:

```
Platform page or API
        ↓
Platform adapter
        ↓
Raw extraction result
        ↓
Validation and normalization
        ↓
Application operation
        ↓
Metadata provenance and conflict handling
        ↓
Database persistence
```

Platform adapters must not bypass validation or directly overwrite user-owned metadata.

## 11.3 Handling missing APIs

For platforms without official APIs:

* Prefer structured page data when available.

* Use DOM extraction only where needed.

* Preserve source references for traceability.

* Validate extracted data before applying it.

* Provide manual correction when extraction is incomplete.

* Respect applicable platform terms, access controls, and privacy boundaries.

* Do not collect or upload browser cookies or unrelated private page data.

Avoid building a universal crawler before the existing platform adapters have been migrated and tested.

## 11.4 Existing adapter migration

Migrate one existing adapter first, preferably the adapter that is best understood and has testable behavior.

Preserve its externally observable behavior where possible.

The migration should separate:

* Platform-specific extraction.

* Domain normalization.

* Application-level updates.

* Transport and persistence.

Do not rewrite every adapter simultaneously.

---

# 12. MCP Integration

MCP is a later integration layer, not the foundation of the application.

## 12.1 Prerequisites

Before adding MCP, the project should have:

* Stable domain concepts.

* Validated application operations.

* Predictable error handling.

* Tested persistence.

* Explicit access to user-owned data.

* Defined boundaries between read and write operations.

## 12.2 Initial MCP capabilities

Start with bounded read operations:

* Search media.

* Filter media by Marks and metadata.

* Retrieve media details.

* Inspect metadata provenance.

* Retrieve selected user-defined collections.

Add write operations only after permission requirements, confirmation behavior, and data integrity rules are clear.

## 12.3 Safety and resource limits

* Validate every MCP input.

* Limit result counts and response sizes.

* Avoid unrestricted database access.

* Avoid exposing filesystem paths, credentials, cookies, or unrelated private data.

* Separate read and write capabilities.

* Make destructive operations explicit and guarded.

* Test that unauthorized data cannot be accessed through alternate query paths.

Do not implement an unrestricted SQL tool merely because an agent might find it convenient.

## 12.4 Transport and lifecycle

Choose the MCP transport according to the actual local deployment model and client compatibility.

Do not introduce remote transport, cloud deployment, or authentication infrastructure before there is a concrete requirement.

---

# 13. Testing and Verification

## 13.1 Testing layers

### Domain tests

Verify identity rules, metadata precedence, Mark behavior, and domain invariants.

### Application tests

Use controlled dependencies to verify application operations, validation, error handling, and conflict resolution.

### Database tests

Verify migrations, constraints, transactions, search behavior, and data preservation.

### Adapter tests

Use representative fixtures for platform pages and API responses. Test malformed, missing, and conflicting metadata.

### API tests

Verify request validation, response contracts, errors, and local access restrictions.

### UI tests

Cover the primary management workflows, including editing metadata, managing Marks, searching records, and handling failed requests.

### End-to-end tests

Add browser-level tests for the most important workflows once the local application can run reliably.

## 13.2 Migration verification

At minimum, run the relevant commands for:

* Dependency installation.

* Type checking.

* Linting.

* Unit tests.

* Database migration tests.

* Extension build.

* Web build.

* Backend startup or build.

* Key end-to-end flows when available.

Only report tests that were actually executed. If an existing test fails before migration, record the baseline failure separately from migration regressions.

## 13.3 No false success claims

The implementation report must distinguish:

* Verified and passing.

* Verified and failing.

* Not run.

* Blocked by environment.

* Not applicable.

A successful TypeScript check does not prove that a browser extension works, and a successful build does not prove that database migrations preserve data. Reality remains annoyingly multi-dimensional.

---

# 14. Implementation Phases

## Phase 0: Read-only audit

Deliver the existing architecture inventory, dependency inventory, version baseline proposal, migration mapping, and risk report.

No code changes.

## Phase 1: Monorepo foundation

* Select the workspace package manager based on the existing repository and actual needs.

* Establish the root workspace configuration.

* Define the root scripts.

* Establish TypeScript base configuration.

* Create only the directories and packages required by the approved migration mapping.

* Preserve dependency versions and existing functionality.

* Verify that the existing extension still builds.

## Phase 2: Enforce module isolation

* Establish package exports.

* Declare workspace dependencies explicitly.

* Remove accidental cross-workspace private imports.

* Separate browser-only and server-only modules.

* Resolve circular dependencies.

* Add lightweight boundary checks where justified.

Do not perform a broad domain rewrite in this phase.

## Phase 3: Confirm architecture and version decisions

* Choose the backend execution model.

* Choose the SQLite driver and data-access approach.

* Choose the schema-validation library.

* Decide whether shared UI components are justified.

* Confirm runtime and package versions.

* Document evidence, trade-offs, and unresolved issues.

No hypothetical future infrastructure should be introduced without a concrete requirement.

## Phase 4: Domain and application foundation

* Define media identity and kinds.

* Define external platform identifiers.

* Define Marks and primary-platform semantics.

* Define metadata provenance and override precedence.

* Implement the first application operations.

* Add domain and application tests.

## Phase 5: Local database and backend

* Implement SQLite persistence.

* Add versioned migrations.

* Implement persistence mappings.

* Add application-backed API operations.

* Establish local access restrictions.

* Verify initialization, updates, queries, and migrations.

## Phase 6: Web management application

* Create the Nuxt application using the verified version baseline.

* Implement poster-wall browsing.

* Implement search and filtering.

* Implement media details and Marks.

* Implement manual metadata editing.

* Implement localization and API error handling.

## Phase 7: Platform adapter migration

* Migrate one existing adapter.

* Preserve existing behavior.

* Add representative extraction fixtures.

* Route extracted metadata through validation and application operations.

* Migrate other adapters incrementally.

## Phase 8: MCP integration

* Expose stable read operations.

* Add bounded search and filtering.

* Define local permissions and lifecycle.

* Add data-isolation and input-validation tests.

* Introduce write operations only when their safety rules are established.

## Phase 9: Stabilization

* Run the complete verification suite.

* Review dependency and workspace boundaries.

* Review database backup and migration behavior.

* Document installation, startup, testing, and troubleshooting.

* Record remaining risks and deferred features.

Cloud deployment remains a separate future project phase.

---

# 15. Acceptance Criteria

The initial local-first foundation is complete when all of the following are satisfied:

* Existing project behavior has been inventoried.

* Existing dependencies and runtime requirements are documented.

* Version constraints and unresolved version decisions are recorded.

* A single, explicit workspace and lockfile strategy is established.

* The existing extension builds under the migrated structure.

* Browser and server runtime code are isolated.

* Shared packages have clear responsibilities and dependency direction.

* No accidental circular workspace dependencies remain.

* Domain and application operations are independently testable.

* SQLite schema changes are versioned.

* Database initialization and migration tests pass or documented blockers remain.

* The local backend exposes validated application operations.

* The web application supports core media browsing and editing workflows.

* Existing platform adapters can be migrated incrementally.

* Metadata provenance and manual overrides are preserved.

* MCP integration is built on application operations rather than direct database access.

* Installation, type checking, tests, and relevant builds have documented results.

* No cloud deployment or unrelated dependency upgrade has been introduced without authorization.

---

# 16. First Agent Task

The first task is **Phase 0 only: read-only repository audit**.

The agent must inspect the actual repository and report:

1. Current directory structure and application entry points.

2. Current package manager, lockfile, Node.js requirements, and dependency versions.

3. Existing extension architecture and platform adapter locations.

4. Existing persistence, models, localization, and testing setup.

5. Dependency boundaries and runtime-isolation problems.

6. A proposed old-path-to-new-path migration mapping.

7. A proposed workspace structure based on actual code.

8. A version compatibility baseline with evidence and unresolved decisions.

9. A recommendation for the local backend architecture and SQLite strategy.

10. A phased migration plan with concrete verification commands and risks.

The agent must not:

* Modify application code.

* Move or rename files.

* Change dependency versions.

* Regenerate lockfiles.

* Add new frameworks or packages.

* Delete files or data.

* Commit, push, publish, or deploy.

The audit report must distinguish observed facts, proposed decisions, and unresolved questions.

Only after reviewing and approving the audit should implementation begin.

---

# 17. Architectural Decision Record Policy

For decisions that materially affect module boundaries, persistence, runtime compatibility, or dependency management, record:

* Context and problem.

* Considered alternatives.

* Chosen approach.

* Reasons for the decision.

* Known trade-offs.

* Evidence and compatibility constraints.

* Conditions that would justify revisiting the decision.

Keep these records concise. Their purpose is to preserve the reasoning behind important decisions, not to create paperwork that outlives the software.

---

# Final Execution Rule

**Audit first. Establish version constraints. Define module boundaries. Migrate incrementally. Build the local system. Integrate MCP. Evaluate cloud deployment later.**

Every phase must leave the project in a verifiable state. Do not combine unrelated architectural changes merely to make the implementation appear faster.

## 执行时最重要的三个约束

第一，Phase 0 必须只读。先拿到实际依赖树、目录结构、构建命令和迁移映射，再决定哪些目录需要移动。不能让 Agent 一边看项目，一边自作主张重写项目。

第二，版本号必须以实际仓库和官方兼容证据为准。这份计划书不预填未经核实的 Node.js、Nuxt、WXT 或数据库驱动版本。版本治理不是收集最新版本号，而是确保整套工具链能一起工作。

第三，不要过早拆出太多 package。`domain`、`application`、`contracts`、`database` 是值得重点评估的边界；`ui`、独立 `server` 以及其他工具层，则必须结合现有代码和真实调用关系决定。Monorepo 是管理依赖与边界的工具，不是目录数量竞赛。
