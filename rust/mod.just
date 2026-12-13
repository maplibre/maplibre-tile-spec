main_crate := 'mlt-core'
just := quote(just_executable())

# if running in CI, treat warnings as errors by setting CARGO_BUILD_WARNINGS to 'deny' unless it is already set
# Use `CI=true just ci-test` to run the same tests as in GitHub CI.
# Use `just env-info` to see the current value of CARGO_BUILD_WARNINGS
ci_mode := if env('CI', '') != '' {'1'} else {''}
export CARGO_BUILD_WARNINGS := env('CARGO_BUILD_WARNINGS', if ci_mode == '1' {'deny'} else {'warn'})
export RUST_BACKTRACE := env('RUST_BACKTRACE', if ci_mode == '1' {'1'} else {'0'})
export NEXTEST_PROFILE := env('NEXTEST_PROFILE', if ci_mode == '1' {'ci'} else {'default'})

# Features excluded from cargo-hack --each-feature iterations (heavy optional instrumentation)
hack_skip := '--exclude-features hotpath,hotpath-alloc,hotpath-mcp,hotpath-callgrind,coverage'

_default: (just '--list' 'rust')

[private]
just *args:
    {{just}} {{args}}

# Regenerate every generated file that `just rust::test` verifies. Needs nightly for wasm.
bless *args: (just 'cargo-install' 'cargo-insta') (just 'cargo-install' 'cargo-hack') (just 'cargo-install' 'cargo-nextest')
    # fixtures first, then the snippets: mlt's docs_hexdumps test reads them, so it fails the
    # insta run below unless they are already current
    {{just}} rust::generate-synthetic-mlts
    {{just}} rust::generate-malformed-mlts
    {{just}} rust::sync-docs-hexdumps

    # __private-v2 is the union of mlt-core's test-gating features, so one pass reaches every
    # snapshot; hotpath stays off because several of mlt's test files are gated on not(hotpath)
    cargo hack insta test --test-runner nextest --dnd --accept --unreferenced=delete \
        --all-targets --ignore-unknown-features \
        --features __private-v2,arbitrary \
        --package mlt-core --package mlt \
        {{args}}
    {{just}} rust::wasm-bless

# Run benchmarks
bench *args: (just 'cargo-install' 'cargo-hack')
    cargo hack bench --all-targets --each-feature {{hack_skip}} \
        --package mlt-core --exclude-no-default-features --exclude-all-features \
        {{args}}

# Run a specific benchmark target
bench-one target='encoding_from_mvt': (just 'cargo-install' 'cargo-hack')
    cargo bench --bench {{target}} -p mlt-core --features __private

alias b := build
# Build the project
build: (just 'cargo-install' 'cargo-hack')
    cargo hack build --all-targets --each-feature {{hack_skip}} \
        --workspace --exclude-no-default-features --exclude-all-features

alias c := check
# Quick compile without building a binary
check: (just 'cargo-install' 'cargo-hack')
    cargo hack check --all-targets --each-feature {{hack_skip}} \
        --workspace --exclude-no-default-features --exclude-all-features
    cd mlt-core/fuzz && cargo check --all-features

# Append the cargo-llvm-cov environment to `file` ($GITHUB_ENV), instrumenting every later CI step
coverage-env file: (just 'cargo-install' 'cargo-llvm-cov')
    #!/usr/bin/env bash
    set -euo pipefail
    if ! rustup component list --installed | grep -q llvm-tools; then
        rustup component add llvm-tools-preview
    fi
    cargo llvm-cov clean --workspace
    cargo llvm-cov show-env | sed "s/'//g" >> {{quote(file)}}

# Write the coverage recorded since `coverage-env` to `target/lcov-<suite>.info`
# Pass `--release` for a suite that ran against release artifacts, or it finds no objects
coverage-report suite *args:
    cargo llvm-cov report --include-build-script --lcov --output-path target/lcov-{{suite}}.info {{args}}

# Run minimal subset of tests to ensure compatibility with MSRV
ci-check: ci-env-info check

# Print environment info for CI
ci-env-info:
    #!/usr/bin/env bash
    set -euo pipefail
    echo "::group::General environment Information"
    echo "Running for '{{main_crate}}' crate {{if ci_mode == '1' {'in CI mode'} else {'in dev mode'} }} on {{os()}} / {{arch()}}"
    echo "PWD {{justfile_directory()}}"
    {{just}} --version
    rustc --version
    cargo --version
    rustup --version
    echo "CARGO_BUILD_WARNINGS='$CARGO_BUILD_WARNINGS'"
    echo "RUST_BACKTRACE='$RUST_BACKTRACE'"
    echo "NEXTEST_PROFILE='$NEXTEST_PROFILE'"
    echo "::endgroup::"

    # Linux
    if command -v lscpu &>/dev/null; then
        echo "::group::lscpu"
        lscpu
        echo "::endgroup::"
    fi
    if [ -f /proc/cpuinfo ]; then
        echo "::group::/proc/cpuinfo"
        cat /proc/cpuinfo
        echo "::endgroup::"
    fi

    # MacOS
    if command -v sysctl &>/dev/null && command -v egrep &>/dev/null; then
        echo "::group::sysctl"
        sysctl -a 2>/dev/null | egrep "^hw" || true # ignore permission denied to some sysctl entries
        echo "::endgroup::"
    fi

# Run linting as expected by CI
ci-lint: ci-env-info test-fmt clippy ci-docs-rs
    {{just}} assert-git-is-clean  # call it explicitly to avoid just optimizing it to just one call

# Run all tests as expected by CI, except the docs, which `ci-test-doc` runs as a job of its own
ci-test: ci-env-info test-features generate-synthetic-mlts generate-malformed-mlts
    {{just}} assert-git-is-clean  # call it explicitly to avoid just optimizing it to just one call

# Build the docs and run the doctests as expected by CI
ci-test-doc: ci-env-info test-doc

# Run all tests as expected by CI for wasm
ci-test-wasm: ci-env-info wasm-test
    {{just}} assert-git-is-clean  # call it explicitly to avoid just optimizing it to just one call

# Run all FFI round-trip tests as expected by CI, building the cdylib once
ci-test-ffi: ci-env-info test-ffi-c test-ffi-cpp test-ffi-kotlin test-ffi-java

# Run minimal subset of tests to ensure compatibility with MSRV
ci-test-msrv: ci-env-info
    #!/usr/bin/env bash
    set -euo pipefail
    # For MSRV, relax all warnings to avoid different warnings per rust version
    unset CI CARGO_BUILD_WARNINGS RUSTDOCFLAGS RUST_BACKTRACE
    # Pre-install cargo-hack and cargo-nextest to avoid CI binstall issues
    {{just}} cargo-install cargo-hack
    {{just}} cargo-install cargo-nextest
    {{just}} rust::ci-check
    {{just}} rust::test
    {{just}} assert-git-is-clean

# Build the layer target (installs `cargo fuzz`)
ci-fuzz-build target: (cargo-fuzz 'build' target '--target' 'x86_64-unknown-linux-gnu')

# Fuzz the target for 30 seconds (installs `cargo fuzz`)
ci-fuzz-run target: (cargo-fuzz 'run' target '--target' 'x86_64-unknown-linux-gnu' '--' '-max_total_time=30' '-max_len=300' '-rss_limit_mb=2048')

# Run coverage against a previously generated corpus and export LCOV for the `coverage` CI job.
# Output: target/llvm-cov/fuzz-<target>.lcov
[working-directory: 'mlt-core']
ci-fuzz-cov target: (just 'cargo-install' 'cargo-fuzz')
    #!/usr/bin/env bash
    set -euo pipefail

    LCOV_OUT="../target/llvm-cov/fuzz-{{target}}.lcov"
    mkdir -p "$(dirname "$LCOV_OUT")"
    {{just}} rust::fuzz-llvm-cov {{target}} "$LCOV_OUT" export --format=lcov
    echo "Fuzz coverage LCOV: $LCOV_OUT"

# Build and package release binary for CI
ci-build-release target artifact_name:
    #!/usr/bin/env bash
    set -euo pipefail
    rustup target add {{target}}
    rustup component add llvm-tools-preview
    case "{{target}}" in
        *-apple-darwin) cargo build --release --target {{target}} --package mlt --bin mlt ;;
        *) {{just}} rust::pgo-build {{target}} ;;
    esac
    cd target/{{target}}/release
    if [ -f mlt.exe ]; then
        7z a ../../../../{{artifact_name}} mlt.exe
    else
        tar -czf ../../../../{{artifact_name}} mlt
    fi

# Build the release `mlt` binary for a target this machine can run, with profile-guided optimization trained on the test fixtures
pgo-build target: (just 'cargo-install' 'cargo-pgo')
    cargo pgo clean
    cargo pgo build -- --target {{target}} --package mlt --bin mlt
    {{just}} rust::pgo-train target/{{target}}/release/mlt ../test/fixtures
    cargo pgo optimize build -- --target {{target}} --package mlt --bin mlt

# Run the instrumented `mlt` over the test fixtures so `cargo pgo optimize` has a profile to read
pgo-train mlt fixtures:
    #!/usr/bin/env bash
    set -euo pipefail
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    for corpus in amazon amazon_here bing omt simple; do
        for version in 1 2; do
            "{{mlt}}" convert "{{fixtures}}/$corpus" "$work/v$version/$corpus" --mlt-version "$version"
        done
        "{{mlt}}" convert "$work/v2/$corpus" "$work/mvt/$corpus" --to mvt
    done
    "{{mlt}}" convert "{{fixtures}}/omt.max1.mbtiles" "$work/omt.mbtiles" --mlt-version 2
    "{{mlt}}" ls "$work/v1" > /dev/null
    "{{mlt}}" ls "$work/v2" > /dev/null
    find "$work/v1" "$work/v2" -name '*.mlt' | while read -r tile; do
        "{{mlt}}" decode "$tile" > /dev/null
    done

# Output version and tag for GITHUB_OUTPUT (append with >> $GITHUB_OUTPUT)
ci-get-release-info package='mlt':
    #!/usr/bin/env bash
    set -euo pipefail
    VERSION=$({{just}} rust::get-crate-field version {{package}})
    echo "version=$VERSION"
    echo "tag=rust-{{package}}-v$VERSION"

# Clean all build artifacts
clean:
    cargo clean
    cargo clean --manifest-path mlt-core/fuzz/Cargo.toml
    rm -rf mlt-core/fuzz/corpus mlt-core/fuzz/artifacts mlt-core/fuzz/coverage mlt-core/fuzz/Cargo.lock
    rm -rf mlt-wasm/pkg mlt-wasm/dist mlt-wasm/node_modules

# Run cargo clippy to lint the code
clippy *args: (just 'cargo-install' 'cargo-hack')
    cargo clippy --all-targets --all-features --workspace {{args}}
    cd mlt-core/fuzz && cargo clippy --all-features {{args}}

# Run the test suite under coverage instrumentation and open the report
coverage *args='--open': (just 'cargo-install' 'cargo-llvm-cov')
    #!/usr/bin/env bash
    set -euo pipefail
    source <(cargo llvm-cov show-env --sh)
    cargo llvm-cov clean --workspace
    {{just}} rust::test
    cargo llvm-cov report --include-build-script {{args}}

# Report per-file region, line and condition coverage for `sources`, the MC/DC stand-in
mcdc *sources:
    ./scripts/mcdc.sh {{sources}}

# Run the encoder with hotpath profiling (timing + allocation tracking)
profile *args:
    cargo run --release -p mlt --features='hotpath,hotpath-alloc,hotpath-mcp' -- {{args}}

# Compress the tiles into `sizes(z, x, y, size)` SQLite DB
compress-db-statistics tile_dir db:
    #!/usr/bin/env bash
    set -euo pipefail
    {
      echo "CREATE TABLE sizes (z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (z, x, y)) WITHOUT ROWID;"
      echo "BEGIN;"
      find {{quote(tile_dir)}} -type f -name '*.mlt' -printf '%f\t%s\n' \
        | awk -F'\t' '{ sub(/\.mlt$/, "", $1); split($1, c, "_"); printf "INSERT INTO sizes VALUES(%s,%s,%s,%s);\n", c[1], c[2], c[3], $2 }'
      echo "COMMIT;"
    } | sqlite3 {{quote(db)}}

# Diff two compressed sizes DBs (produced by `compress-db-statistics`).
size-diff prev curr:
    sqlite3 {{prev}} -cmd "ATTACH DATABASE '{{curr}}' AS current_head;" < scripts/diff.sql

# Run the hotpath Cloud benchmarks natively and under Callgrind, writing one merged report per benchmark to `report_dir`
# Set HOTPATH_UPLOAD to upload the merged reports
ci-hotpath-bench tiles report_dir:
    #!/usr/bin/env bash
    set -euo pipefail
    cargo build -q --release -p mlt --features hotpath-alloc,hotpath-cloud,hotpath-callgrind
    # One thread, so both runs of a benchmark meet the tiles and the dedup cache in the same order
    export RAYON_NUM_THREADS=1 HOTPATH_OUTPUT_FORMAT=json
    native_dir=$(mktemp -d)
    mkdir -p {{quote(report_dir)}}
    benches=(
        "mlt-convert {{tiles}} /tmp/mlt-out/"
        "mlt-convert-v2 --mlt-version 2 {{tiles}} /tmp/mlt-v2-out/"
        "mlt-decode-v1 --to mvt /tmp/mlt-out/ /tmp/mvt-from-v1/"
        "mlt-decode-v2 --to mvt /tmp/mlt-v2-out/ /tmp/mvt-from-v2/"
    )
    native() {
        local name=$1; shift
        env -u HOTPATH_UPLOAD HOTPATH_BENCHMARK="$name" HOTPATH_OUTPUT_PATH="$native_dir/$name.json" \
            target/release/mlt convert "$@"
    }
    callgrind() {
        local name=$1; shift
        local report={{quote(report_dir)}}/$name.json
        HOTPATH_BENCHMARK="$name" HOTPATH_OUTPUT_PATH="$report" HOTPATH_MERGE_REPORT="$native_dir/$name.json" \
            HOTPATH_UPLOAD_RESPONSE_PATH="$native_dir/$name.upload.json" \
            HOTPATH_CALLGRIND_OUT_FILE="$native_dir/callgrind.out.%p" \
            valgrind -q --tool=callgrind --instr-atstart=no --callgrind-out-file="$native_dir/callgrind.out.%p" \
            target/release/mlt convert "$@"
        jq -e '.meta.run == "merged" and (.functions_icount.data | length > 0) and (.functions_timing.data | length > 0)' \
            "$report" > /dev/null
        if [ -n "${HOTPATH_UPLOAD:-}" ]; then test -s "$native_dir/$name.upload.json"; fi
    }
    for bench in "${benches[@]}"; do native $bench; done
    # The decodes read what the converts write, so each pair runs once the one before is done
    for pair in "0 1" "2 3"; do
        pids=()
        for i in $pair; do callgrind ${benches[$i]} & pids+=($!); done
        for pid in "${pids[@]}"; do wait "$pid"; done
    done

# Download ~5k benchmark tiles (z0-z6) from Protomaps into outdir.
# Skips if a previous complete download is detected (.complete sentinel).
# ODbL-licensed OSM data; extraction explicitly permitted by Protomaps.
download-benchmark-tiles outdir='/tmp/benchmark-tiles' maxzoom='6': (just 'install-pmtiles')
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -f "{{outdir}}/.complete" ]; then
        echo "{{outdir}} already has tiles, skipping download"
        exit 0
    fi
    TMPFILE=$(mktemp /tmp/benchmark-XXXXXX.pmtiles)
    trap 'rm -f "$TMPFILE"' EXIT
    pmtiles extract \
        https://data.source.coop/protomaps/openstreetmap/v4.pmtiles \
        "$TMPFILE" \
        --maxzoom={{maxzoom}}
    python3 - "{{outdir}}" "{{maxzoom}}" "$TMPFILE" << 'PYEOF'
    import gzip, os, sys
    from pmtiles.reader import Reader, MmapSource, Compression

    out, maxzoom, src = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    os.makedirs(out, exist_ok=True)
    count = 0
    with open(src, "rb") as f:
        reader = Reader(MmapSource(f))
        is_gzip = reader.header()["tile_compression"] == Compression.GZIP
        for z in range(maxzoom + 1):
            for x in range(2 ** z):
                for y in range(2 ** z):
                    data = reader.get(z, x, y)
                    if data:
                        if is_gzip:
                            data = gzip.decompress(data)
                        with open(os.path.join(out, f"{z}_{x}_{y}.mvt"), "wb") as of:
                            of.write(data)
                        count += 1
    print(f"Extracted {count} tiles to {out}")
    PYEOF
    touch "{{outdir}}/.complete"

# Build and open code documentation
docs *args='--open':
    DOCS_RS=1 cargo doc --no-deps {{args}} --features arbitrary --workspace

alias f := fmt
fmt: (_fmt) (_fmt '--manifest-path' 'mlt-core/fuzz/Cargo.toml')

# Reformat code. If nightly is available, use it for better results.
_fmt *ARGS:
    #!/usr/bin/env bash
    set -euo pipefail
    if (rustup toolchain list | grep nightly && rustup component list --toolchain nightly | grep rustfmt) &> /dev/null; then
        echo 'Reformatting Rust code using nightly Rust fmt to sort imports'
        cargo +nightly fmt --all {{ARGS}} -- --config imports_granularity=Module,group_imports=StdExternalCrate
    else
        echo 'Reformatting Rust with the stable cargo fmt.  Install nightly with `rustup install nightly` for better results'
        cargo fmt --all {{ARGS}}
    fi

# Reformat all Cargo.toml files (installs `cargo sort`)
fmt-toml *args: (just 'cargo-install' 'cargo-sort')
    cargo sort --workspace --grouped {{args}}

# Fuzz the layer target (installs `cargo fuzz`)
fuzz target='layer' *args: (cargo-fuzz 'run' target '--target' 'x86_64-unknown-linux-gnu' '--' args)

# Seed the layer fuzz corpus from all .mlt test files (run once, or after new .mlts are added)
fuzz-seed target='layer': (just 'cargo-install' 'fd' 'fd-find')
    mkdir -p mlt-core/fuzz/corpus/{{target}}
    fd . ../test --extension mlt --threads=1 --exec cp --force {} mlt-core/fuzz/corpus/{{target}}/
    {{just}} rust::fuzz-cmin {{target}}

# Minimize the fuzz corpus for target (slow - run occasionally to prune redundant entries)
fuzz-cmin target='layer': (cargo-fuzz 'cmin' target '--target' 'x86_64-unknown-linux-gnu')

# Collect coverage from the fuzz corpus and open an HTML report (installs `cargo fuzz`, `rustfilt`)
[working-directory: 'mlt-core']
fuzz-cov target='layer': (just 'cargo-install' 'cargo-fuzz') (just 'cargo-install' 'rustfilt')
    #!/usr/bin/env bash
    set -euo pipefail

    HTML_DIR="fuzz/coverage/{{target}}/html"
    mkdir -p "$HTML_DIR"
    {{just}} rust::fuzz-llvm-cov {{target}} "" show \
        --format=html \
        --output-dir="$HTML_DIR" \
        --show-instantiations \
        --show-line-counts-or-regions \
        --Xdemangler=rustfilt
    echo "Coverage report: $HTML_DIR/index.html"
    xdg-open "$HTML_DIR/index.html" 2>/dev/null || open "$HTML_DIR/index.html" 2>/dev/null || true

# Minimize the crash in file (installs `cargo fuzz`)
fuzz-tmin file target='layer': (cargo-fuzz 'tmin' target file)

# Get any package's field from the metadata
get-crate-field field package=main_crate: (just 'assert-cmd' 'jq')
    cargo metadata --format-version 1 | jq -e -r '.packages | map(select(.name == "{{package}}")) | first | .{{field}} | select(. != null)'

# Get the minimum supported Rust version (MSRV) for the crate
get-msrv package=main_crate: (get-crate-field 'rust_version' package)

# Run formatting, cargo check, and clippy for local development
lint: fmt check clippy test

# Find the minimum supported Rust version and update Cargo.toml
msrv: (just 'cargo-install' 'cargo-msrv')
    cargo msrv find --write-msrv --ignore-lockfile --component rustfmt -- {{just}} rust::ci-test-msrv

# Build mlt-py and launch a Python interpreter with mlt pre-imported
[working-directory: 'mlt-py']
py: (just 'cargo-install' 'maturin')
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ ! -d ".venv" ]]; then
        echo "Please make sure to create your virtual environment by running 'python -m venv .venv'"
        exit 1
    fi
    source .venv/bin/activate
    maturin develop
    python3 -i -c "import maplibre_tiles; print('maplibre_tiles ready - try: maplibre_tiles.decode_mlt(data)')"

# Build mlt-py and run its Python test suite (pytest)
[working-directory: 'mlt-py']
py-test: (just 'cargo-install' 'maturin')
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ ! -d ".venv" ]]; then python3 -m venv .venv; fi
    source .venv/bin/activate
    python -m pip install --quiet --upgrade pip pytest hypothesis mapbox_vector_tile
    maturin develop
    python -m pytest tests/ -q

py-publish:
    docker run --rm -v $(pwd):/io ghcr.io/pyo3/maturin build --release

# Run cargo-release
release *args='': (just 'cargo-install' 'release-plz')
    release-plz {{args}}

# Check semver compatibility with prior published version
semver *args: (just 'cargo-install' 'cargo-semver-checks') (just 'cargo-install' 'cargo-hack')
    cargo hack semver-checks --each-feature {{hack_skip}} \
        --package mlt-core --exclude-no-default-features --exclude-all-features \
        {{args}}

# Regenerate diplomat FFI bindings
[working-directory: 'mlt-ffi']
sync-ffi-bindings: (just 'cargo-install' 'diplomat-tool') (just 'assert-cmd' 'clang-format') (just 'assert-cmd' 'ktlint') (just 'assert-cmd' 'jextract')
    #!/usr/bin/env bash
    set -euo pipefail

    diplomat-tool c      generated/c      -e src/lib.rs
    diplomat-tool cpp    generated/cpp    -e src/lib.rs
    diplomat-tool kotlin generated/kotlin -e src/lib.rs
    clang-format -style=WebKit -i tests/c/*.c tests/cpp/*.cpp generated/c/* generated/cpp/*
    ktlint --format ./**/*.kt

    JAVA_SRC=generated/java/src/main/java
    UMBRELLA="$(mktemp -d)"
    trap 'rm -rf "$UMBRELLA"' EXIT
    for header in generated/c/*.h; do
        case "$header" in *.d.h) ;; *) echo "#include \"$(basename "$header")\"" ;; esac
    done > "$UMBRELLA/mlt_ffi.h"
    rm -rf "$JAVA_SRC/org/maplibre/mlt/ffi/raw"
    jextract --output "$JAVA_SRC" --target-package org.maplibre.mlt.ffi.raw --header-class-name mlt_ffi_h \
        -I generated/c "$UMBRELLA/mlt_ffi.h"

_build-ffi-lib:
    cargo build --release -p mlt-ffi

# Build the release `mlt` binary that the hexdump recipes shell out to, once per run
_build-mlt-release:
    cargo build --bin mlt --release

# Run the C FFI round-trip test (builds cdylib, compiles + runs test)
test-ffi-c: _build-ffi-lib
    #!/usr/bin/env bash
    set -euo pipefail
    LIB_DIR="$(pwd)/target/release"
    gcc mlt-ffi/tests/c/test_round_trip.c \
        -I mlt-ffi/generated/c \
        -L "$LIB_DIR" -lmlt_ffi \
        -o target/test_ffi_c
    LD_LIBRARY_PATH="$LIB_DIR" target/test_ffi_c

# Run the C++ FFI round-trip test (builds cdylib, compiles + runs test)
test-ffi-cpp: _build-ffi-lib
    #!/usr/bin/env bash
    set -euo pipefail
    LIB_DIR="$(pwd)/target/release"
    g++ -std=c++20 mlt-ffi/tests/cpp/test_round_trip.cpp \
        -I mlt-ffi/generated/cpp \
        -L "$LIB_DIR" -lmlt_ffi \
        -o target/test_ffi_cpp
    LD_LIBRARY_PATH="$LIB_DIR" target/test_ffi_cpp

# Run the Kotlin FFI round-trip test (builds cdylib, compiles + runs test)
test-ffi-kotlin: _build-ffi-lib (just 'assert-cmd' 'java')
    #!/usr/bin/env bash
    set -euo pipefail
    case "$(uname -s)-$(uname -m)" in
        Linux-x86_64)        CLASSIFIER=linux-x86_64;    LIB=libmlt_ffi.so    ;;
        Linux-aarch64)       CLASSIFIER=linux-aarch64;   LIB=libmlt_ffi.so    ;;
        Darwin-arm64)        CLASSIFIER=macos-aarch64;   LIB=libmlt_ffi.dylib ;;
        Darwin-x86_64)       CLASSIFIER=macos-x86_64;    LIB=libmlt_ffi.dylib ;;
        FreeBSD-amd64)       CLASSIFIER=freebsd-x86_64;  LIB=libmlt_ffi.so    ;;
        FreeBSD-arm64)       CLASSIFIER=freebsd-aarch64; LIB=libmlt_ffi.so    ;;
        MINGW*-*|MSYS*-*|CYGWIN*-*) CLASSIFIER=windows-x86_64; LIB=mlt_ffi.dll ;;
        *) echo "::error::Unsupported host $(uname -s)-$(uname -m)"; exit 1 ;;
    esac

    NATIVES="mlt-ffi/generated/kotlin/build/natives/$CLASSIFIER"
    mkdir -p "$NATIVES"
    cp "target/release/$LIB" "$NATIVES/$LIB"

    cd mlt-ffi/generated/kotlin
    ./gradlew --console=plain --no-daemon test -Pversion=0.0.0-test

# Run the Java FFI round-trip test, generating the raw bindings with jextract
test-ffi-java: _build-ffi-lib (just 'assert-cmd' 'java')
    #!/usr/bin/env bash
    set -euo pipefail
    case "$(uname -s)-$(uname -m)" in
        Linux-x86_64)        CLASSIFIER=linux-x86_64;    LIB=libmlt_ffi.so    ;;
        Linux-aarch64)       CLASSIFIER=linux-aarch64;   LIB=libmlt_ffi.so    ;;
        Darwin-arm64)        CLASSIFIER=macos-aarch64;   LIB=libmlt_ffi.dylib ;;
        Darwin-x86_64)       CLASSIFIER=macos-x86_64;    LIB=libmlt_ffi.dylib ;;
        FreeBSD-amd64)       CLASSIFIER=freebsd-x86_64;  LIB=libmlt_ffi.so    ;;
        FreeBSD-arm64)       CLASSIFIER=freebsd-aarch64; LIB=libmlt_ffi.so    ;;
        MINGW*-*|MSYS*-*|CYGWIN*-*) CLASSIFIER=windows-x86_64; LIB=mlt_ffi.dll ;;
        *) echo "::error::Unsupported host $(uname -s)-$(uname -m)"; exit 1 ;;
    esac

    NATIVES="mlt-ffi/generated/java/build/natives/$CLASSIFIER"
    mkdir -p "$NATIVES"
    cp "target/release/$LIB" "$NATIVES/$LIB"

    cd mlt-ffi/generated/java
    ./gradlew --console=plain --no-daemon test -Pversion=0.0.0-test

# Regenerate the Python type stub for mlt-py
sync-pyo3-stubs:
    cargo run -p mlt-py --bin stub-gen --features abi3

# Sync the version field in mlt-py/pyproject.toml to match mlt-py/Cargo.toml
sync-pyo3-version:
    #!/usr/bin/env bash
    set -euo pipefail
    VERSION=$({{just}} rust::get-crate-field version mlt-py)
    PYPROJECT="mlt-py/pyproject.toml"
    sed -i "s/^version = \".*\"/version = \"$VERSION\"/" "$PYPROJECT"
    echo "Synced $PYPROJECT to version $VERSION"

# Regenerate every docs/snippets/0x0N/*.mlt.hexdump from its test/synthetic/0x0N/*.mlt fixture
sync-docs-hexdumps: _build-mlt-release (just 'cargo-install' 'fd' 'fd-find')
    #!/usr/bin/env bash
    set -euo pipefail
    for dump in ../docs/snippets/0x0*/*.mlt.hexdump; do
        fixture="../test/synthetic/$(basename "$(dirname "$dump")")/$(basename "$dump" .hexdump)"
        target/release/mlt hexdump "$fixture" > "$dump"
        echo "Regenerated $dump from $fixture"
    done

# Sync the version field in mlt-wasm/package.json to match mlt-wasm/Cargo.toml
sync-wasm-version:
    #!/usr/bin/env bash
    set -euo pipefail
    VERSION=$({{just}} rust::get-crate-field version mlt-wasm)
    PACKAGE_JSON="mlt-wasm/package.json"
    jq --arg VERSION "$VERSION" '.version = $VERSION' "$PACKAGE_JSON" > "$PACKAGE_JSON.tmp" && mv "$PACKAGE_JSON.tmp" "$PACKAGE_JSON"
    echo "Synced $PACKAGE_JSON to version $VERSION"
    if [ -f "mlt-wasm/package-lock.json" ]; then
        PACKAGE_LOCK="mlt-wasm/package-lock.json"
        jq --arg VERSION "$VERSION" '.version = $VERSION | .packages[""].version = $VERSION' "$PACKAGE_LOCK" > "$PACKAGE_LOCK.tmp" && mv "$PACKAGE_LOCK.tmp" "$PACKAGE_LOCK"
        echo "Synced $PACKAGE_LOCK to version $VERSION"
    fi

alias t := test
# Run all tests
test: test-features
    {{just}} rust::generate-synthetic-mlts
    {{just}} rust::generate-malformed-mlts
    {{just}} rust::test-doc

# Build every feature combination, then run each test once.
# mlt-core runs only `__private` and `__private-v2`: every test of its other combinations is among
# theirs over the same code, since `__private` only widens visibility and `arbitrary` only adds derives.
test-features: (just 'cargo-install' 'cargo-hack') (just 'cargo-install' 'cargo-nextest')
    cargo hack nextest run --no-run --all-targets --each-feature {{hack_skip}} \
        --workspace --exclude-no-default-features --exclude-all-features
    cargo hack nextest run --all-targets --no-tests=warn --each-feature {{hack_skip}} \
        --workspace --exclude mlt-core --exclude-no-default-features --exclude-all-features
    cargo nextest run --all-targets -p mlt-core --no-default-features --features __private
    cargo nextest run --all-targets -p mlt-core --no-default-features --features __private-v2
    # mlt's only features are hotpath ones, which compile out its `not(hotpath)` test files,
    # and `--exclude-no-default-features` above skips its default build, so run that here
    cargo nextest run --all-targets -p mlt

# Test documentation generation
# Doc-tests stay on `cargo test`, the only runner that executes them
test-doc: (docs '--document-private-items')
    cargo test --doc --features arbitrary --package mlt-core

# Simulate docs.rs for all workspace crates and verify docs can build offline.
ci-docs-rs:
    #!/usr/bin/env bash
    set -euo pipefail
    rustup toolchain install nightly --profile minimal
    export DOCS_RS=1
    export RUSTDOCFLAGS="${RUSTDOCFLAGS:+$RUSTDOCFLAGS } --cfg docsrs"
    cargo fetch --locked
    CARGO_NET_OFFLINE=true cargo +nightly doc --workspace --no-deps --locked

# Test code formatting
test-fmt: (fmt-toml '--check' '--check-format')
    cargo fmt --all -- --check

# Test workspace publishing with --dry-run
test-publish:
    cargo publish --workspace --dry-run

# Find unused dependencies
udeps: (just 'cargo-install' 'cargo-udeps')
    cargo +nightly udeps --all-targets --workspace --all-features

# Update all dependencies, including breaking changes
update:  (just 'cargo-install' 'cargo-upgrade' 'cargo-edit')
    cargo upgrade --incompatible --compatible ignore
    cargo update
    cd mlt-core/fuzz && cargo upgrade --incompatible --compatible ignore
    cd mlt-core/fuzz && cargo update

# Generate synthetic .mlt files and ensure there are no duplicates
generate-synthetic-mlts *args:
    #!/usr/bin/env bash
    set -euo pipefail
    rm -rf ../test/synthetic/0x01-rust ../test/synthetic/0x02-rust
    cargo run -p mlt-synthetics -- {{args}}
    {{just}} rust::validate-synthetic
    {{just}} _assert-all-mlt-files-different

# Generate test/malformed from the synthetic .mlt files, and the table in its README
generate-malformed-mlts *args:
    rm -rf ../test/malformed/0x01 ../test/malformed/0x02
    cargo run -p mlt-synthetics --bin malformed -- {{args}}

# Decode every tile in test/malformed and compare each error with its pinned one
test-malformed:
    # test_each_path lists the tiles at compile time, and cargo does not rebuild when one is added
    touch mlt-core/tests/malformed.rs
    cargo test -p mlt-core --test malformed --features decoding,unstable-v2

# Write an annotated .mlt.hexdump next to every .mlt in test/synthetic
generate-synthetic-hexdumps: _build-mlt-release (just 'cargo-install' 'fd' 'fd-find')
    fd . ../test/synthetic -e mlt -x {{just}} rust::_hexdump-one {} {}.hexdump
    # Drop hexdumps whose .mlt is gone, so a renamed fixture cannot leave one behind
    # --no-ignore --hidden because .gitignore hides *.hexdump from fd's default search
    fd . ../test/synthetic -e hexdump --no-ignore --hidden -x bash -c '[ -f "${1%.hexdump}" ] || rm "$1"' _ {}

# Write the annotated hexdump of the `src` .mlt fixture to `dest`.
# A failure is recorded in `dest` rather than aborting, so one broken fixture cannot
# hide every other file's diff. Callers build the binary first via _build-mlt-release.
[private]
_hexdump-one src dest:
    #!/usr/bin/env bash
    set -euo pipefail
    code=0
    err="$(target/release/mlt hexdump --color never {{quote(src)}} 2>&1 >{{quote(dest)}})" || code=$?
    if [ "$code" -ne 0 ]; then
        printf '!! hexdump failed with exit code %s\n%s\n' "$code" "$err" > {{quote(dest)}}
    fi

# Create .dump files for all .mlt files in test/synthetic for all languages
generate-synthetic-dumps: _build-mlt-release (just 'cargo-install' 'fd' 'fd-find')
    fd . ../test/synthetic -e mlt -x sh -c 'target/release/mlt dump {} > {.}.dump || echo "Failed to dump {}"'

# Run mlt-wasm benches
[working-directory: 'mlt-wasm']
wasm-bench: wasm-build
    npm run bench

# Install the wasm-bindgen CLI the lockfile pins, so wasm-pack never builds it under the wasm-only RUSTFLAGS
_wasm-bindgen-cli:
    #!/usr/bin/env bash
    set -euo pipefail
    version=$(grep -A1 '^name = "wasm-bindgen"$' Cargo.lock | sed -n 's/^version = "\(.*\)"$/\1/p')
    if [ "$(wasm-bindgen --version 2>/dev/null)" != "wasm-bindgen $version" ]; then
        if command -v cargo-binstall > /dev/null; then
            cargo binstall wasm-bindgen-cli@$version --no-confirm --force --locked
        else
            cargo install wasm-bindgen-cli --version $version --force --locked
        fi
    fi

# Build the mlt-wasm package (compiles Rust to WASM and TypeScript)
[working-directory: 'mlt-wasm']
wasm-build: (just 'cargo-install' 'wasm-pack') _wasm-bindgen-cli
    npm ci --no-fund --no-audit
    npm run build

# Run mlt-wasm tests
[working-directory: 'mlt-wasm']
wasm-test: wasm-build
    npm run test

# Update the committed mlt-wasm vitest snapshots, which `wasm-test` only verifies
[working-directory: 'mlt-wasm']
wasm-bless: wasm-build
    npm run test:bless

# Run the mlt-wasm tests against an instrumented build and export LCOV to target/lcov-wasm.info
[working-directory: 'mlt-wasm']
wasm-coverage: (just 'cargo-install' 'wasm-pack') _wasm-bindgen-cli
    #!/usr/bin/env bash
    set -euo pipefail
    rustup component add llvm-tools-preview --toolchain nightly
    PROFRAW_DIR="$PWD/../target/wasm-coverage"
    rm -rf "$PROFRAW_DIR"
    mkdir -p "$PROFRAW_DIR"
    # Cargo emits the IR only when it recompiles mlt-wasm, and stale IR would not match the counters
    mkdir -p ../target/wasm32-unknown-unknown
    find ../target/wasm32-unknown-unknown -name 'mlt_wasm*.ll' -delete
    touch src/*.rs
    npm ci --no-fund --no-audit
    npm run build:wasm-coverage
    # Every test file gets its own wasm instance, so every one of them dumps its own .profraw
    MLT_WASM_PROFRAW_DIR="$PROFRAW_DIR" npm run test

    HOST=$(rustup run nightly rustc -vV | sed -n 's/^host: //p')
    LLVM_BIN="$(rustup run nightly rustc --print sysroot)/lib/rustlib/$HOST/bin"
    # llvm-cov cannot read a coverage map out of a .wasm, so it reads mlt-wasm's own LLVM IR
    # compiled for the host instead. mlt-core's IR does not survive that, it is covered natively.
    mapfile -t LL_FILES < <(find ../target/wasm32-unknown-unknown -name 'mlt_wasm*.ll')
    if [ ${#LL_FILES[@]} -eq 0 ]; then
        echo "::error::the instrumented build emitted no LLVM IR for mlt-wasm"
        exit 1
    fi
    OBJECTS=()
    for i in "${!LL_FILES[@]}"; do
        "$LLVM_BIN/llc" -mtriple="$HOST" -filetype=obj "${LL_FILES[$i]}" -o "$PROFRAW_DIR/mlt_wasm-$i.o"
        OBJECTS+=(-object "$PROFRAW_DIR/mlt_wasm-$i.o")
    done
    "$LLVM_BIN/llvm-profdata" merge -sparse "$PROFRAW_DIR"/*.profraw -o "$PROFRAW_DIR/wasm.profdata"
    "$LLVM_BIN/llvm-cov" export --format=lcov --ignore-filename-regex='/\.cargo/registry/|/rustc/' \
        --instr-profile="$PROFRAW_DIR/wasm.profdata" "${OBJECTS[@]}" > ../target/lcov-wasm.info
    echo "Wasm coverage LCOV: target/lcov-wasm.info"

# Validate every .mlt in test/synthetic against corresponding .json (GeoJSON)
validate-synthetic:
    {{just}} mlt ls --validate-to-json --details basic ../test/synthetic/

[private]
[working-directory: 'mlt-core']
cargo-fuzz *args:  (just 'cargo-install' 'cargo-fuzz')
    cargo +nightly fuzz {{args}}

# Resolve llvm-cov from the nightly sysroot and run it against the fuzz profdata for target.
# Pass output_file="" to write to stdout, or a path to redirect stdout there.
[private]
[working-directory: 'mlt-core']
fuzz-llvm-cov target output_file *args:
    #!/usr/bin/env bash
    set -euo pipefail

    rustup component add llvm-tools-preview --toolchain nightly
    cargo +nightly fuzz coverage {{target}} --target x86_64-unknown-linux-gnu

    SYSROOT=$(rustup run nightly rustc --print sysroot)
    HOST=$(rustup run nightly rustc -vV | sed -n 's/^host: //p')
    LLVM_COV="$SYSROOT/lib/rustlib/$HOST/bin/llvm-cov"
    FUZZ_DIR="fuzz"
    TARGET_BIN=$(find target -type f -name '{{target}}' -path '*/coverage/*/release/{{target}}' 2>/dev/null | head -1)
    echo "target_bin: $TARGET_BIN" >&2
    PROFDATA="$FUZZ_DIR/coverage/{{target}}/coverage.profdata"
    [ -n "{{output_file}}" ] && exec > "{{output_file}}"
    "$LLVM_COV" {{args}} "$TARGET_BIN" \
        --instr-profile="$PROFDATA" \
        --ignore-filename-regex="(/.cargo/registry|/rustup/toolchains)"
