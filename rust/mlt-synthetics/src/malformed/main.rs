//! Writes `test/malformed/` by editing synthetic tiles, and the table of them in its README.

mod cases;
mod edit;

use std::collections::HashMap;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::{fs, io};

use clap::Parser as _;
use mlt_core::dump::{UNANNOTATED, annotate_tile};
use mlt_core::{Decoder, MltError, MltResult, Parser};

use crate::cases::{Case, cases, raw_cases};
use crate::edit::EditError;

#[derive(clap::Parser)]
#[command(about = "Generate malformed MLT tiles from the synthetic ones")]
struct Args {
    /// Root directory of the synthetic tiles the edits start from
    #[arg(long, default_value = "../test/synthetic/")]
    synthetics: PathBuf,

    /// Root directory the malformed tiles and their README go to
    #[arg(long, default_value = "../test/malformed/")]
    malformed: PathBuf,
}

const TABLE_START: &str = "<!-- cases:start -->";
const TABLE_END: &str = "<!-- cases:end -->";

/// Why a malformed tile or the README cannot be written.
#[derive(Debug, thiserror::Error)]
enum Error {
    #[error(transparent)]
    Edit(#[from] EditError),
    #[error("the base {base} does not decode: {source}")]
    BaseDoesNotDecode {
        base: &'static str,
        source: MltError,
    },
    #[error("the edits leave {0} unchanged")]
    Unchanged(&'static str),
    #[error("the edited tile stops parsing at offset {reached}, before the edit at {edit}")]
    StopsBefore { reached: usize, edit: usize },
    #[error("same bytes as {0}")]
    SameBytesAs(&'static str),
    #[error("cannot read {}: {source}", .path.display())]
    Read { path: PathBuf, source: io::Error },
    #[error("cannot write {}: {source}", .path.display())]
    Write { path: PathBuf, source: io::Error },
    #[error("{TABLE_START} and {TABLE_END} must both be present")]
    NoTable,
}

fn main() -> ExitCode {
    let args = Args::parse();
    if let Err(err) = clear(&args) {
        eprintln!("{err}");
        return ExitCode::FAILURE;
    }
    let mut failures = 0;
    let mut table = String::from(
        "> [!TIP]\n\
         > `just rust::generate-malformed-mlts` writes this table from `rust/mlt-synthetics/src/malformed/`.\n\
         > Do not edit it by hand.\n\
         \n\
         | File | Bytes | Defect |\n\
         |------|-------|--------|\n",
    );
    let mut by_content = HashMap::new();
    let raw = raw_cases()
        .into_iter()
        .map(|c| (c.name, c.defect, Ok(c.bytes.to_vec())));
    let edited = cases()
        .into_iter()
        .map(|c| (c.name, c.defect, build(&args, &c)));
    let mut rows = Vec::new();
    for (name, defect, bytes) in raw.chain(edited) {
        let result = bytes.and_then(|bytes| {
            if let Some(other) = by_content.insert(bytes.clone(), name) {
                return Err(Error::SameBytesAs(other));
            }
            let path = args.malformed.join(format!("{name}.mlt"));
            write(&path, &bytes)?;
            Ok(bytes.len())
        });
        match result {
            Ok(len) => rows.push(format!("| `{name}.mlt` | {len} | {defect} |")),
            Err(err) => {
                eprintln!("{name}: {err}");
                failures += 1;
            }
        }
    }
    rows.sort();
    for row in rows {
        writeln!(table, "{row}").unwrap();
    }
    if let Err(err) = write_table(&args, &table) {
        eprintln!("README: {err}");
        failures += 1;
    }
    if failures > 0 {
        eprintln!("{failures} malformed tiles failed");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

/// The bytes of `case`, after checking that its edits did what they name.
fn build(args: &Args, case: &Case) -> Result<Vec<u8>, Error> {
    let path = args.synthetics.join(format!("{}.mlt", case.base));
    let tile = fs::read(&path).map_err(|source| Error::Read { path, source })?;
    decode(&tile).map_err(|source| Error::BaseDoesNotDecode {
        base: case.base,
        source,
    })?;
    let edited = case.edits.apply(&tile)?;
    if edited.bytes == tile {
        return Err(Error::Unchanged(case.base));
    }
    if let Some(edit) = edited.must_reach {
        let (tree, _) = annotate_tile(&edited.bytes);
        let reached = tree
            .regions
            .iter()
            .find(|r| r.label == UNANNOTATED)
            .map_or(edited.bytes.len(), |r| r.offset);
        if reached < edit {
            return Err(Error::StopsBefore { reached, edit });
        }
    }
    Ok(edited.bytes)
}

fn decode(data: &[u8]) -> MltResult<()> {
    let mut dec = Decoder::default();
    for layer in Parser::default().parse_layers(data)? {
        layer.into_tile(&mut dec)?;
    }
    Ok(())
}

/// Write `bytes` to `path`, creating its directory.
/// Delete the tiles of an earlier run, so a renamed or dropped case leaves none behind.
fn clear(args: &Args) -> Result<(), Error> {
    for version in ["0x01", "0x02"] {
        let path = args.malformed.join(version);
        match fs::remove_dir_all(&path) {
            Err(source) if source.kind() != io::ErrorKind::NotFound => {
                return Err(Error::Write { path, source });
            }
            _ => {}
        }
    }
    Ok(())
}

fn write(path: &Path, bytes: &[u8]) -> Result<(), Error> {
    fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))
        .and_then(|()| fs::write(path, bytes))
        .map_err(|source| Error::Write {
            path: path.to_path_buf(),
            source,
        })
}

/// Replace the README's table between its markers, keeping the prose around it.
fn write_table(args: &Args, table: &str) -> Result<(), Error> {
    let path = args.malformed.join("README.md");
    let readme = fs::read_to_string(&path).map_err(|source| Error::Read {
        path: path.clone(),
        source,
    })?;
    let (Some(start), Some(end)) = (readme.find(TABLE_START), readme.find(TABLE_END)) else {
        return Err(Error::NoTable);
    };
    let head = &readme[..start + TABLE_START.len()];
    let tail = &readme[end..];
    write(&path, format!("{head}\n{table}{tail}").as_bytes())
}
