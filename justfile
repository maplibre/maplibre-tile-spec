#!/usr/bin/env just --justfile

mod cpp
mod java
mod inspector 'inspector'
mod rust
mod ts

just := quote(just_executable())
ci_mode := if env('CI', '') != '' {'1'} else {''}

# By default, show the list of all available commands
@_default:
    {{just}} --list --list-submodules

bench:
    {{just}} rust::bench
    {{just}} java::bench
    {{just}} ts::bench

# Run integration tests, and override what we expect the output to be with the actual output
bless: _clean-int-test _test-run-int
    {{just}} rust::bless
    # after rust::bless, which regenerates the synthetic tiles the inspector indexes
    {{just}} inspector::bless
    rm -rf test/expected && mv test/output test/expected

# Delete all build files for multiple languages
clean:
    {{just}} rust::clean
    {{just}} java::clean
    {{just}} ts::clean
    {{just}} cpp::clean

# Run all formatting in every language
fmt:
    {{just}} rust::fmt
    {{just}} java::fmt
    {{just}} ts::fmt
    {{just}} cpp::fmt

# Run linting in every language. Run `just fmt` to fix formatting issues.
lint: check-commit-authors
    {{just}} rust::lint
    {{just}} java::lint
    {{just}} ts::lint
    {{just}} cpp::lint

# Check that no commit credits an AI tool as author, committer or co-author instead of `Assisted-by:` (default: commits not on main)
[positional-arguments]
check-commit-authors *args:
    #!/usr/bin/env bash
    # MapLibre's AI policy (https://github.com/maplibre/maplibre/blob/main/AI_POLICY.md)
    # keeps the human contributor the author; credit a tool with an `Assisted-by:` trailer
    # instead, which this leaves alone. A squash merge turns each commit's author into a
    # co-author, so the authors of a pull request's commits count as much as its trailers.
    # Other bots, and people's own bot accounts, pass.
    #
    #   just check-commit-authors [<revision-range>]   each commit in the range
    #   just check-commit-authors --message <file>     a message being committed, with the
    #                                                  commit's identities (prek's commit-msg hook)
    #   just check-commit-authors --author <identity>  a pull request's author, whom its squash
    #                                                  merge may credit ("<id+login@users.noreply.github.com>")
    #   just check-commit-authors --squash-message <file>
    #                                                  the message auto-merge saved for a squash merge
    set -euo pipefail

    # Commits as records of four fields: the commit, its author, its committer
    # and its message. \036 ends a record and \037 ends a field.
    if [[ $# -eq 2 && $1 == --message ]]; then
        message=$2
        # `git var` gives the identities this commit will have, `--author` and
        # the GIT_AUTHOR_* variables included; drop their timestamps.
        ident() { git var "$1" | sed -E 's/ [0-9]+ [-+][0-9]{4}$//'; }
        commits() {
            printf 'commit\037%s\037%s\037' \
                "$(ident GIT_AUTHOR_IDENT)" "$(ident GIT_COMMITTER_IDENT)"
            # What git strips from the message: comment lines, and everything
            # below `git commit --verbose`'s scissors line.
            sed -e '/^# -* >8 -*$/,$d' -e '/^#/d' "$message"
            printf '\036'
        }
    elif [[ $# -eq 2 && $1 == --author ]]; then
        author=$2
        commits() { printf 'pull request\037%s\037\037\036' "$author"; }
    elif [[ $# -eq 2 && $1 == --squash-message ]]; then
        message=$2
        commits() {
            printf 'squash message\037\037\037'
            cat "$message"
            printf '\036'
        }
    elif [[ $# -le 1 && ${1:-} != -* ]]; then
        range=${1:-}
        if [[ -z $range ]]; then
            # The commits not yet on maplibre/maplibre-tile-spec's main, whatever its remote is called.
            remote=$(git remote -v | awk '$2 ~ /maplibre\/maplibre-tile-spec(\.git)?$/ && $3 == "(fetch)" { print $1; exit }')
            range="${remote:+$remote/}main..HEAD"
        fi
        commits() {
            git log --format='%h%x1f%an <%ae>%x1f%cn <%ce>%x1f%B%x1e' "$range"
        }
    else
        echo "usage: just check-commit-authors [<revision-range>] | --message <file>" \
            "| --author <identity> | --squash-message <file>" >&2
        exit 2
    fi

    commits | awk '
    BEGIN {
        RS = "\036"
        FS = "\037"
        # The GitHub accounts of AI tools, and of the apps that commit for them.
        split("copilot copilot-swe-agent[bot] github-advanced-security[bot] " \
              "claude[bot] cursor[bot] devin-ai-integration[bot] " \
              "chatgpt-codex-connector[bot] google-labs-jules[bot] " \
              "gemini-code-assist[bot] greptile-apps[bot] factory-droid[bot] " \
              "coderabbitai[bot] amazon-q-developer[bot]", logins, " ")
        for (i in logins) ai_logins[logins[i]] = 1
        # The addresses AI tools commit as. Not whole domains: the staff of AI
        # companies commit from them too.
        split("noreply@anthropic.com noreply@openai.com copilot@github.com " \
              "cursoragent@cursor.com amp@ampcode.com agent@warp.dev " \
              "noreply@opencode.ai noreply@aider.chat", addresses, " ")
        for (i in addresses) ai_addresses[addresses[i]] = 1
        # Whole names, once normalized, of AI tools. Not ones that are also
        # given names, such as Claude, Devin or Jules.
        split("copilot|codex|chatgpt|openai|anthropic|cursor|cursor agent|" \
              "claude code|opencode|gemini|aider|windsurf|devin ai", names, "|")
        for (i in names) ai_names[names[i]] = 1
        failed = 0
    }

    # Why an identity ("Name <email>") is rejected, or "" when it is not.
    function rejection(identity,    name, email, login) {
        name = identity
        email = ""
        if (match(identity, /<[^>]*>/)) {
            name = substr(identity, 1, RSTART - 1)
            email = tolower(substr(identity, RSTART + 1, RLENGTH - 2))
        }
        # Lowercase, without parenthesized notes such as "(1m context)" or a
        # "[bot]" suffix, and with punctuation other than version dots as spaces.
        name = tolower(name)
        gsub(/\([^)]*\)|\[bot\]/, " ", name)
        gsub(/[^a-z0-9.]+/, " ", name)
        gsub(/^ +| +$/, "", name)

        # The GitHub account of a noreply address: [<id>+]<login>@users.noreply.github.com.
        login = ""
        if (email ~ /@users\.noreply\.github\.com$/) {
            login = email
            sub(/@.*/, "", login)
            sub(/^[0-9]+\+/, "", login)
        }

        if (login in ai_logins) return "an AI tool\047s account"
        if (email in ai_addresses) return "an AI tool\047s address"
        if (name in ai_names) return "an AI tool\047s name"
        # A tool and its model: "Claude Opus 5.5", "GitHub Copilot Autofix",
        # "GPT-5", "GLM 5.2".
        if (name ~ /^(anthropic )?claude (opus|sonnet|haiku|fable|code|instant)( |$)/ ||
            name ~ /^(github )?copilot( |$)/ ||
            name ~ /^(openai |google |xai )?(gpt|chatgpt|codex|gemini|grok|glm|qwen|deepseek|llama|mistral|claude) ?[0-9]/)
            return "an AI tool\047s name"
        return ""
    }

    function check(commit, role, identity,    why) {
        gsub(/^[ \t]+|[ \t\r]+$/, "", identity)
        why = rejection(identity)
        if (why != "") {
            printf "%s: %s %s is %s\n", commit, role, identity, why
            failed = 1
        }
    }

    NF >= 4 {
        commit = $1
        sub(/^\n+/, "", commit)
        check(commit, "author", $2)
        check(commit, "committer", $3)
        lines = split($4, line, "\n")
        for (i = 1; i <= lines; i++) {
            if (tolower(line[i]) ~ /^[ \t]*co-authored-by[ \t]*:/) {
                identity = line[i]
                sub(/^[^:]*:/, "", identity)
                check(commit, "co-author", identity)
            }
        }
    }

    END {
        if (failed) {
            print "\nCredit an AI tool with an `Assisted-by:` trailer, not as an author, committer" \
                  "\nor co-author (https://github.com/maplibre/maplibre/blob/main/AI_POLICY.md)."
            exit 1
        }
    }
    ' >&2

# Run all tests in every language, including integration tests
test: test-int
    {{just}} rust::test
    {{just}} java::test
    {{just}} ts::test
    {{just}} cpp::test

# Run integration tests, ensuring that the output matches the expected output
test-int: _clean-int-test _test-run-int (_diff-dirs "test/output" "test/expected")

docs: inspector::build
    docker run --rm -it -p 8000:8000 -v ${PWD}:/docs zensical/zensical:latest

docs-build: rust::wasm-build inspector::build
    docker run --rm -v ${PWD}:/docs zensical/zensical:latest build

# Merge the lcov and JaCoCo coverage reports in `dir` into one Cobertura report at `out`
coverage-merge dir out: (cargo-install 'grcov')
    #!/usr/bin/env bash
    set -euo pipefail
    mkdir -p "$(dirname {{quote(out)}})"
    grcov {{quote(dir)}} --source-dir . \
        --ignore '**/build/**' --ignore '**/target/**' --ignore '**/node_modules/**' \
        --output-types cobertura --output-path {{quote(out)}}

# Extract version from a tag by removing language prefix and 'v' prefix
ci-extract-version language tag:
    @echo "{{replace(replace(tag, language + '-', ''), 'v', '')}}"

# Run the mlt CLI tool with the given arguments from current dir.
[no-cd]
[positional-arguments]  # avoids shell expansions
mlt *args:
    cargo run --manifest-path {{join(justfile_directory(), 'rust', 'Cargo.toml')}} --package mlt -- "$@"

# Run the mlt CLI tool with the given arguments from current dir.
[no-cd]
[positional-arguments]  # avoids shell expansions
mlt-rel *args:
    cargo run --release --manifest-path {{join(justfile_directory(), 'rust', 'Cargo.toml')}} --package mlt -- "$@"

# Ensure a command is available
assert-cmd command:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! type {{command}} > /dev/null; then
        echo "Command '{{command}}' could not be found. Please make sure it has been installed on your computer."
        exit 1
    fi

# Install a Cargo tool if missing (uses cargo-binstall when available)
cargo-install $COMMAND $INSTALL_CMD='' *args='':
    #!/usr/bin/env bash
    set -euo pipefail
    unset CARGO_BUILD_WARNINGS
    binstall_args="{{ if env('CI', '') != '' {'--no-confirm --no-track --disable-telemetry'} else {''} }}"
    if ! command -v $COMMAND > /dev/null; then
        if ! command -v cargo-binstall > /dev/null; then
            echo "$COMMAND could not be found. Installing it with    cargo install ${INSTALL_CMD:-$COMMAND} --locked {{args}}"
            cargo install ${INSTALL_CMD:-$COMMAND} --locked {{args}}
        else
            echo "$COMMAND could not be found. Installing it with    cargo binstall ${INSTALL_CMD:-$COMMAND} $binstall_args --locked"
            cargo binstall ${INSTALL_CMD:-$COMMAND} $binstall_args --locked
        fi
    fi

# Install the pmtiles CLI and Python pmtiles library (needed by download-benchmark-tiles)
install-pmtiles:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! command -v pmtiles > /dev/null; then
        OS=$(uname -s | tr '[:upper:]' '[:lower:]')
        ARCH=$(uname -m)
        case "$OS-$ARCH" in
            linux-x86_64)   SUFFIX="Linux_x86_64"   ;;
            linux-aarch64)  SUFFIX="Linux_arm64"     ;;
            darwin-x86_64)  SUFFIX="Darwin_x86_64"   ;;
            darwin-arm64)   SUFFIX="Darwin_arm64"    ;;
            *) echo "Unsupported platform: $OS-$ARCH"; exit 1 ;;
        esac
        AUTH=()
        if [ -n "${GITHUB_TOKEN:-}" ]; then
            AUTH=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
        fi
        ASSET_URL=$(curl -sSf "${AUTH[@]}" https://api.github.com/repos/protomaps/go-pmtiles/releases/latest | \
            jq -r ".assets[] | select(.name | test(\"${SUFFIX}\")) | .browser_download_url")
        if [ -z "$ASSET_URL" ] || [ "$ASSET_URL" = "null" ]; then
            echo "Could not find pmtiles release for $SUFFIX"; exit 1
        fi
        curl -sSfL "$ASSET_URL" | sudo tar -xz -C /usr/local/bin pmtiles
    fi
    echo "pmtiles: $(pmtiles version)"
    pip install --break-system-packages pmtiles 2>/dev/null \
        || pip install pmtiles

# Make sure the git repo has no uncommitted changes. Fails only if CI envvar is set.
assert-git-is-clean:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -n "$(git status --porcelain --untracked-files=all)" ]; then
        >&2 echo "::error::git repo is not clean. Make sure compilation and tests artifacts are in the .gitignore, and no repo files are modified."
        if [[ "{{ci_mode}}" == "1" ]]; then
            >&2 echo "::group::git status"
            git status
            >&2 echo "::endgroup::"
            >&2 echo "::group::git diff (tracked changes)"
            git add . --intent-to-add
            git --no-pager diff
            >&2 echo "::endgroup::"
            exit 1
        else
            >&2 echo "git repo is not clean, but not failing because CI mode is not enabled."
        fi
    fi

_clean-int-test:
    rm -rf test/output && mkdir -p test/output

_diff-dirs OUTPUT_DIR EXPECTED_DIR:
    #!/usr/bin/env bash
    set -euo pipefail
    echo "** Comparing {{OUTPUT_DIR}} with {{EXPECTED_DIR}}..."
    if ! diff --brief --recursive --new-file {{OUTPUT_DIR}} {{EXPECTED_DIR}}; then
        echo "** Expected output does not match actual output"
        echo "** You may want to run 'just bless' to update expected output"
        exit 1
    else
        echo "** Expected output matches actual output"
    fi

_test-run-int:
    echo "TODO: Add integration test command, outputting to test/output"
    echo "fake output by copying expected into output so that the rest of the script works"
    # TODO: REMOVE THIS, and replace it with a real integration test run
    cp -r test/expected/* test/output

# Ensure there are no duplicate synthetic MLT files by comparing their hashes.
_assert-all-mlt-files-different dir='test/synthetic':
    #!/usr/bin/env bash
    set -euo pipefail
    all_hashes=$(find {{quote(dir)}} -name '*.mlt' -exec sha256sum {} \; | sort)
    duplicates=$(echo "$all_hashes" | awk '{print $1}' | uniq -d)
    if [ -n "$duplicates" ]; then
        echo "::error::Duplicate synthetic MLT files found"
        while IFS= read -r hash; do
            echo ""
            echo "$all_hashes" | grep "^$hash " | awk '{print "  - " $2}'
        done <<< "$duplicates"
        exit 1
    fi
