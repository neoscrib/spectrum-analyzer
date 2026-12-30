# Spectrum SDR engineering standards

These standards apply to maintained code in this repository. Keep generated bindings, build output and vendored upstream code separate. Make changes in their source or build scripts and regenerate them when needed.

## Working in this repository

- Read the relevant README sections, implementation, package scripts and tests before editing. Use npm, the lockfile and the repository's pinned toolchain.
- Deliver small, reviewable changes that cover a complete behavior. Separate moves and formatting from behavior changes. Refactor as part of the work and avoid unrelated rewrites.
- Preserve user settings, recordings, notebooks and offline access. Validate imported data and test migrations against existing saved data. Keep private recordings, credentials and machine-specific settings out of Git.
- Verify protocol layouts, device capabilities and external contracts. Document assumptions, limitations and changes to user-visible behavior. Keep generated test signals, replay data and live observations clearly distinguished.

## TypeScript and JavaScript

- Use the project's native TypeScript 7 compiler in strict mode. Check indexed access, exact optional properties and switch fallthrough. Represent absence explicitly. Validate external values as `unknown` before using them.
- Never use `any`, including implicit or asserted `any`. Avoid casts and non-null assertions that hide missing validation. Do not bypass checking with `@ts-ignore` or `@ts-nocheck`.
- Infer local types. Give exported functions explicit return types and give domain models, worker messages and API boundaries meaningful names. Prefer discriminated unions, exhaustive switches and immutable state updates.
- Prefer arrow functions for utilities, hooks, handlers and callbacks. Use other forms where semantics require them, such as generators, constructors or a dynamic `this`.
- Leave a blank line after imports. Use one variable per declaration and braces for every control-flow body, including early returns. Avoid nested ternaries. Use guard clauses, switches or named values while preserving evaluation order.
- Await promises deliberately. Handle errors and cancellation, release resources on every exit and discard stale asynchronous results. Remove debugging output from application code. Keep intentional diagnostics in test and command-line tools.

## React and UI

- Use one React component per file, including private components. Name the file after the component. Prefer named exports and keep lazy loading at feature boundaries.
- Use block-bodied arrow components typed as `React.FC<IComponentNameProps>`. Name the props interface `I<ComponentName>Props`. Use `React.FC` for components without props and type-only imports for types. Leave a blank line before the component's explicit return.
- Keep JSX focused on presentation. Move stateful workflows into hooks, domain logic into pure modules and persistence, networking and hardware access into services. Call hooks unconditionally. Derive values during render, clean up subscriptions and memoize only for a reason.
- Reuse existing controls, Lucide icons and CSS in `src/styles.css`. Give icon buttons accessible names and hide decorative icons from assistive technology. Use stable keys, semantic controls, visible focus and predictable dialog focus restoration.
- Support narrow touch screens and keyboard and mouse use on desktop. Check both sides of the 580 px phone breakpoint. Preserve controls and reception when panels fold. Show meaningful empty, loading, stale, unsupported and error states.

## File size and refactoring

| Maintained source | Target | Hard limit |
| --- | ---: | ---: |
| React component file (`.tsx`) | 200 lines | 250 lines |
| TypeScript file (`.ts`) | 300 lines | 400 lines |

- Aim for functions of at most 40 lines and at most three levels of nested control flow. Extract cohesive helpers and use early exits. Keep styling separate from component logic. Styled component definitions do not count toward the component limit.
- Review any file growing by more than 150 lines. Split oversized files by responsibility into components, hooks, types, services and helpers with their own tests. Preserve public contracts. Avoid splitting by line number or compressing code to satisfy a limit.
- When working in an oversized legacy file, extract the behavior being changed and reduce the remaining file. Keep new files within the limits.

## Receiver and DSP boundaries

- Keep receiver lifecycle and ordered retuning in the radio layer. Respect the source's actual sample rate, format, capabilities and tuning limits. Keep center frequency, display span and demodulation bandwidth distinct.
- Declare decoder requirements in `src/decoders.ts`, load adapters dynamically through `src/dsp/plugins.ts` and use typed events from `src/types.ts`. Keep native code and WASM glue out of UI and metadata imports. Audio is optional.
- Keep sample processing in workers. Preserve sample clocks, continuity, buffer ownership and configuration revisions. Bound queues and report gaps. Release decoder and GPU resources on replacement or stop. Keep the CPU fallback usable.
- Avoid copying IQ or allocating per sample in hot loops. Benchmark performance-sensitive changes and verify output against deterministic fixtures. Test chunk boundaries, retuning, disconnects and cancellation where relevant.
- Preserve local processing and offline operation. Keep private data and API responses out of the service worker's asset cache. Avoid interrupting active reception or recording for an app update.

## Go backend

- Write idiomatic Go, use `gofmt` and prefer the standard library. Keep HTTP and WebSocket handlers thin. Separate validation, transport, upstream clients and signal processing.
- Validate requests server-side, including destinations, sizes, formats and authorization where applicable. Propagate contexts, bound timeouts and response sizes, close resources and wrap errors with actionable context.
- Use structured logging without credentials or user data. Introduce narrow interfaces where they support real implementations or test doubles. Use table-driven tests for validation and error paths.

## Linting, testing and verification

- Use type-aware Oxlint with the repository's security checks and Prettier integration. Use `npm run lint:fix` and `npm run format` for fixes and review the diff. Prefer the Oxc editor integration for fixes on save.
- Keep rules enabled. Prefer validation, narrowing, own-property checks and maps for dynamic keys. Only suppress a proven false positive at the narrowest scope, naming the rule and explaining why the access is safe. Keep mock-specific exceptions confined to tests.
- Pair every discrete source module with a focused unit test. Match names, such as `RadioStatus.tsx` and `RadioStatus.test.tsx`, `tuning.ts` and `tuning.test.ts`, or `tle.go` and `tle_test.go`. Move or add tests with every extraction. Keep pure declarations free of behavior.
- Test observable behavior, meaningful edge cases, accessibility and regressions. Use deterministic signals, simulated receivers and local services in ordinary tests. Keep live hardware and private captures opt-in. Avoid placeholder tests and excessive mocking.
- Use Vitest for unit tests and Playwright for browser behavior. Check desktop and phone layouts, keyboard and touch interaction, and offline behavior where relevant. Include integration tests for worker, API and native boundaries.
- For code changes, run `npm run check:standards`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build` (includes type checking). Run the relevant `test:browser:*`, `test:wasm-artifacts`, `test:bridge`, `test:dmr` and `test:api` scripts. Run `go vet ./...` in changed Go modules.
- Run `npm run test:release` locally before pushing to `master`. See [README verification](README.md#verification) for prerequisites. Report checks run, failures, limitations and anything left unverified.
