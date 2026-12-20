# Agent instructions

**TypeScript**: before touching `ts/`, read [`ts/AGENTS.md`](ts/AGENTS.md).

## Code

- **Performance-critical**: decoders run on every rendered tile. Read data in one pass, slice instead of copy, and allocate outside per-feature and per-value loops. Speedups come with numbers from `just rust::bench` or `just ts::bench`.
- **Unrepresentable states**: make invalid states unrepresentable, in types and in v2 wire structures.
- **Valid encoders**: input that can't be encoded to spec is an encoder error.
- **Parity**: all decoders accept and reject the same tiles, apart from listed [known gaps](test/malformed/README.md#a-tile-your-decoder-accepts).
- **Stable v1**: v1 stays compatible; new format work goes into v2 (`unstable-v2` in Rust).
- **Reuse first**: look for an existing helper, factory or v1 function before writing one.
- **Comments**: only the why, in a line or two. A doc comment says what the name and signature can't, one sentence per line. Follow-ups go in your reply.

## Tests

- **Fixtures first**: a case a [synthetic](test/synthetic/README.md) or [malformed](test/malformed/README.md) tile can express gets a tile, and so does every new decoder check. Delete the hand-written tests a tile covers, in the lowest PR where it passes.
- **Round trips**: unit tests for what no tile reaches encode a value, decode it and compare with the input.
- **DAMP**: one case per test, its name carrying the explanation, with inline setup and a straight-line body; fixture runners are the exception. A `describe` groups several tests.
- **Exact errors**: assert the whole error message.
- **Red first**: watch each new test fail before your change.

## Commits

- **AI attribution**: credit AI tools with an `Assisted-by: <tool> <email>` trailer, never as author, committer or `Co-authored-by:`. `just check-commit-authors` checks the branch, CI and the prek commit-msg hook enforce it.
- **No tool advertising**: no "Generated with ..." lines or similar tool plugs in commits, PR descriptions, comments or docs.

## Pull requests

- **One concern**: split larger work into a `gh stack`, with fixtures before their consumers and moves or renames on their own. Each PR is tested on its own.
- **Self-review**: read the whole diff before opening a PR or marking it ready.
- **Title**: Conventional Commits in plain language, e.g. `fix(rust): decoding a layer without features no longer panics`.
- **Body**: the problem in a sentence or two, then how you fixed it, justified by the behaviour it fixes. End with the model and harness that did the work, e.g. `Claude Opus 5.5 in Claude Code`.
- **Evidence**: UI changes need before/after images, motion or timing changes need a short video. Upload them to the PR on GitHub, never commit PR-only screenshots or assets.
