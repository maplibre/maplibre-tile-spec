# TypeScript agent instructions

- **Layout**: put new code in the existing module that matches where `rust/mlt-core` keeps it.
- **Names**: `encodeX` mirrors `decodeX`. Use the spec's vocabulary (`int32`, not `int`) and verb-first function names.
- **Types**, in new code: `type` for data, `interface` only for something with methods, free functions over classes, discriminant fields over `instanceof`, narrowing over `as`, `undefined` over `null`.
- **Small surface**: inline one-line functions, and export only what another file imports.
- **Specs**: tests for `name.ts` go in `name.spec.ts` beside it.
- **Consumers**: a PR that changes what `src/index.ts` exports needs to include how maplibre-gl-js is affected.
