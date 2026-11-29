# Agent instructions

## Commits

- **AI attribution**: credit AI tools with an `Assisted-by: <tool> <email>` trailer, never as author, committer or `Co-authored-by:`. `just check-commit-authors` checks the branch, CI and the prek commit-msg hook enforce it.
- **No tool advertising**: no "Generated with ..." lines or similar tool plugs in commits, PR descriptions, comments or docs.

## Pull requests

- **Title**: Conventional Commits in plain language, e.g. `fix(rust): decoding a layer without features no longer panics`.
- **Body**: the problem in a sentence or two, then how you fixed it. End with the model and harness that did the work, e.g. `Claude Opus 5.5 in Claude Code`.
- **Evidence**: UI changes need before/after images, motion or timing changes need a short video. Upload them to the PR on GitHub, never commit PR-only screenshots or assets.
