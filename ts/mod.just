just := quote(just_executable())

_default: (just '--list' 'ts')

[private]
just *args:
    {{just}} {{args}}

# Build the package, then type check the sources and the bundled typings
build: install
    npm run build
    npm run typecheck

# Quick compile/type check
check: build

# Run all CI steps: lint, test, build
ci-test: lint test build
    {{just}} assert-git-is-clean

# Delete build artifacts
clean:
    rm -rf node_modules dist

# Reformat code
fmt: install
    npm run format

# Install dependencies
install:
    npm ci

# Run linting
lint: install
    npm run lint
    npm run format:check

# Run tests
test: install
    npm run test

# Update the committed vitest snapshots, which `test` only verifies
bless: install
    npm run test:bless

# Run benchmark
bench: install
    npm run bench
