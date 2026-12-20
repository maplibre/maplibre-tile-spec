# TypeScript agent instructions

- **Layout**: put new code in the existing module that matches where `rust/mlt-core` keeps it.
- **Names**: `encodeX` mirrors `decodeX`. Use the spec's vocabulary (`int32`, not `int`), verb-first function names, and a named constant for a magic number used more than once.
- **Types**, in code you write or extend: `type` for data, `interface` only for something with methods, free functions over classes, discriminant fields over `instanceof`, narrowing over `as`, `undefined` over `null`.
- **Small surface**: inline one-line functions, and export only what another file imports.
- **Bundle size**: maplibre-gl-js ships this package, so v2 shares v1's codecs and helpers wherever the formats agree.
- **Specs**: tests for `name.ts` go in `name.spec.ts` beside it. `it.each` runs fixture tiles, and every other case gets its own `it`.
- **Consumers**: a PR that changes what `src/index.ts` exports needs to include how maplibre-gl-js is affected.
