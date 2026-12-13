//! Byte edits addressed by the labels `mlt_core::dump::annotate_tile` gives a tile's regions.

use std::ops::Range;

use mlt_core::MltError;
use mlt_core::dump::{Region, annotate_tile};

/// Edits to a tile, and whether the length prefixes around them follow.
///
/// A path joins region labels with `/`, e.g. `layer[0]/column[1]/data/byte_length`.
/// A segment matches a label exactly or up to the label's first space, so `column[1]` matches `column[1] OptF32 "val"`.
#[derive(Debug, Clone, Default)]
pub struct Edits {
    list: Vec<Edit>,
    keep_lengths: bool,
}

/// One change to the region at `path`.
#[derive(Debug, Clone)]
struct Edit {
    path: &'static str,
    op: Op,
}

#[derive(Debug, Clone)]
enum Op {
    Replace(Vec<u8>),
    ReplaceAt(usize, Vec<u8>),
    Varint(u64),
    Bits { mask: u8, value: u8 },
    Encoding(u8),
    Truncate(usize),
    Delete,
    InsertAfter(Vec<u8>),
    Duplicate,
}

/// Appends edits to [`Edits`], one method per edit op.
pub trait Editor: Sized {
    /// The edits the methods append to.
    fn edits(&mut self) -> &mut Edits;

    /// Replace the region's bytes.
    fn set_bytes(self, path: &'static str, bytes: &[u8]) -> Self {
        push(self, path, Op::Replace(bytes.to_vec()))
    }

    /// Replace bytes inside the region, starting `offset` bytes into it.
    fn set_bytes_at(self, path: &'static str, offset: usize, bytes: &[u8]) -> Self {
        push(self, path, Op::ReplaceAt(offset, bytes.to_vec()))
    }

    /// Replace a one-byte region.
    fn set_byte(self, path: &'static str, byte: u8) -> Self {
        self.set_bytes(path, &[byte])
    }

    /// Re-encode a varint region, whose width may change.
    fn set_varint(self, path: &'static str, value: u64) -> Self {
        push(self, path, Op::Varint(value))
    }

    /// Set the bits under `mask` of a one-byte region to `value`, counted from the mask's lowest bit.
    fn set_bits(self, path: &'static str, mask: u8, value: u8) -> Self {
        push(self, path, Op::Bits { mask, value })
    }

    /// Replace the encoding byte of the stream at `path`.
    fn set_encoding(self, path: &'static str, byte: u8) -> Self {
        push(self, path, Op::Encoding(byte))
    }

    /// Drop the last `count` bytes of the region.
    fn truncate(self, path: &'static str, count: usize) -> Self {
        push(self, path, Op::Truncate(count))
    }

    /// Remove the region.
    fn delete(self, path: &'static str) -> Self {
        push(self, path, Op::Delete)
    }

    /// Insert bytes right after the region.
    fn insert_after(self, path: &'static str, bytes: &[u8]) -> Self {
        push(self, path, Op::InsertAfter(bytes.to_vec()))
    }

    /// Insert a copy of the region right after it.
    fn duplicate(self, path: &'static str) -> Self {
        push(self, path, Op::Duplicate)
    }

    /// Keep every layer `size` and stream `byte_length` as it was, because the mismatch is the defect.
    fn keep_lengths(mut self) -> Self {
        self.edits().keep_lengths = true;
        self
    }
}

impl Editor for Edits {
    fn edits(&mut self) -> &mut Edits {
        self
    }
}

fn push<E: Editor>(mut editor: E, path: &'static str, op: Op) -> E {
    editor.edits().list.push(Edit { path, op });
    editor
}

/// Why edits cannot be applied to a tile.
#[derive(Debug, thiserror::Error)]
pub enum EditError {
    #[error("the base tile does not annotate: {0}")]
    NotAnnotated(MltError),
    #[error("no region `{segment}` in path `{path}`")]
    NoRegion {
        segment: &'static str,
        path: &'static str,
    },
    #[error("region `{segment}` is ambiguous in path `{path}`")]
    Ambiguous {
        segment: &'static str,
        path: &'static str,
    },
    #[error("{path} is not one byte")]
    NotOneByte { path: &'static str },
    #[error("{path} has no encoding byte")]
    NoEncoding { path: &'static str },
    #[error("{path} is shorter than {len} bytes")]
    TooShort { path: &'static str, len: usize },
    #[error("edits overlap at offset {at}")]
    Overlap { at: usize },
    #[error("no varint at offset {at}")]
    NoVarint { at: usize },
    #[error("the length at offset {at} says {says}, but its span is {span} bytes")]
    LengthMismatch { at: usize, says: u64, span: usize },
}

/// The edited tile, and how far a parser must get through it before the edits can stop it.
#[derive(Debug, PartialEq, Eq)]
pub struct Edited {
    pub bytes: Vec<u8>,
    /// The first edit's offset, or the start of the column or stream holding it.
    /// A stream header is parsed whole before any of its fields is annotated.
    /// `None` when the lengths are kept, since a stale length may stop a parser anywhere.
    pub must_reach: Option<usize>,
}

/// Replace `remove` bytes at `at` with `insert`. The length fields whose span holds `anchor` count the change.
struct Splice {
    at: usize,
    remove: usize,
    insert: Vec<u8>,
    anchor: Range<usize>,
}

/// A varint that holds the byte length of `span`.
struct LengthField {
    field: Range<usize>,
    span: Range<usize>,
}

impl Edits {
    /// Apply the edits to `tile`, each resolved against the annotation of the unedited tile.
    pub fn apply(&self, tile: &[u8]) -> Result<Edited, EditError> {
        let (tree, err) = annotate_tile(tile);
        if let Some(err) = err {
            return Err(EditError::NotAnnotated(err));
        }
        let regions = tree.regions.as_slice();
        let mut splices = self
            .list
            .iter()
            .map(|edit| splice(regions, tile, edit))
            .collect::<Result<Vec<_>, _>>()?;
        splices.sort_by_key(|s| s.at);
        for pair in splices.windows(2) {
            if pair[0].at + pair[0].remove > pair[1].at {
                return Err(EditError::Overlap { at: pair[1].at });
            }
        }
        let must_reach = splices
            .first()
            .map_or(tile.len(), |s| must_reach(regions, s.at));
        if !self.keep_lengths {
            let fixes = fix_lengths(&length_fields(regions, tile)?, &splices);
            splices.extend(fixes);
            splices.sort_by_key(|s| s.at);
        }
        let mut bytes = Vec::with_capacity(tile.len());
        let mut cursor = 0;
        for s in &splices {
            bytes.extend_from_slice(&tile[cursor..s.at]);
            bytes.extend_from_slice(&s.insert);
            cursor = s.at + s.remove;
        }
        bytes.extend_from_slice(&tile[cursor..]);
        Ok(Edited {
            bytes,
            must_reach: (!self.keep_lengths).then_some(must_reach),
        })
    }
}

/// The start of the deepest container below a layer that holds `at`, or `at` itself.
fn must_reach(regions: &[Region], at: usize) -> usize {
    regions
        .iter()
        .filter(|r| r.container && r.depth > 0 && span(r).contains(&at))
        .max_by_key(|r| r.depth)
        .map_or(at, |r| r.offset)
}

fn splice(regions: &[Region], tile: &[u8], edit: &Edit) -> Result<Splice, EditError> {
    let path = edit.path;
    let index = resolve(regions, path)?;
    let anchor = span(&regions[index]);
    let in_place = |insert: Vec<u8>| Splice {
        at: anchor.start,
        remove: anchor.len(),
        insert,
        anchor: anchor.clone(),
    };
    let after = |insert: Vec<u8>| Splice {
        at: anchor.end,
        remove: 0,
        insert,
        anchor: anchor.clone(),
    };
    Ok(match &edit.op {
        Op::Replace(bytes) => in_place(bytes.clone()),
        Op::ReplaceAt(offset, bytes) => {
            let len = offset + bytes.len();
            if len > anchor.len() {
                return Err(EditError::TooShort { path, len });
            }
            Splice {
                at: anchor.start + offset,
                remove: bytes.len(),
                insert: bytes.clone(),
                anchor: anchor.clone(),
            }
        }
        Op::Varint(value) => in_place(varint(*value)),
        Op::Bits { mask, value } => {
            let [byte] = tile[anchor.clone()] else {
                return Err(EditError::NotOneByte { path });
            };
            let bits = (value << mask.trailing_zeros()) & mask;
            in_place(vec![(byte & !mask) | bits])
        }
        Op::Encoding(byte) => {
            let Some((_, encoding)) =
                children(regions, Some(index)).find(|(_, r)| r.label == "encoding")
            else {
                return Err(EditError::NoEncoding { path });
            };
            let field = span(encoding);
            Splice {
                at: field.start,
                remove: field.len(),
                insert: vec![*byte],
                anchor: field,
            }
        }
        Op::Truncate(count) => {
            if *count > anchor.len() {
                return Err(EditError::TooShort { path, len: *count });
            }
            let cut = anchor.end - count..anchor.end;
            Splice {
                at: cut.start,
                remove: *count,
                insert: Vec::new(),
                anchor: cut,
            }
        }
        Op::Delete => in_place(Vec::new()),
        Op::InsertAfter(bytes) => after(bytes.clone()),
        Op::Duplicate => after(tile[anchor.clone()].to_vec()),
    })
}

/// The index of the region `path` names.
fn resolve(regions: &[Region], path: &'static str) -> Result<usize, EditError> {
    let mut found = None;
    for segment in path.split('/') {
        let mut matches =
            children(regions, found).filter(|(_, r)| label_matches(&r.label, segment));
        found = match (matches.next(), matches.next()) {
            (Some((i, _)), None) => Some(i),
            (None, _) => return Err(EditError::NoRegion { segment, path }),
            (Some(_), Some(_)) => return Err(EditError::Ambiguous { segment, path }),
        };
    }
    Ok(found.expect("split yields at least one segment"))
}

fn label_matches(label: &str, segment: &str) -> bool {
    label == segment
        || label
            .strip_prefix(segment)
            .is_some_and(|rest| rest.starts_with(' '))
}

/// The direct children of the region at `parent`, or the top-level regions for `None`.
fn children(regions: &[Region], parent: Option<usize>) -> impl Iterator<Item = (usize, &Region)> {
    let (start, depth) = parent.map_or((0, 0), |p| (p + 1, regions[p].depth + 1));
    regions
        .iter()
        .enumerate()
        .skip(start)
        .take_while(move |(_, r)| r.depth >= depth)
        .filter(move |(_, r)| r.depth == depth)
}

fn span(region: &Region) -> Range<usize> {
    region.offset..region.offset + region.len
}

/// Every layer `size` and stream `byte_length` of an annotated tile.
fn length_fields(regions: &[Region], tile: &[u8]) -> Result<Vec<LengthField>, EditError> {
    let mut fields = Vec::new();
    for (index, parent) in regions.iter().enumerate().filter(|(_, r)| r.container) {
        let find = |label: &str| {
            children(regions, Some(index))
                .map(|(_, r)| r)
                .find(|r| r.label == label)
        };
        let field = if let Some(size) = find("size").filter(|_| parent.depth == 0) {
            Some((span(size), span(size).end..span(parent).end))
        } else if let (Some(len), Some(data)) = (find("byte_length"), find("data")) {
            Some((span(len), span(data)))
        } else {
            None
        };
        if let Some((field, span)) = field {
            let at = field.start;
            let says = read_varint(&tile[field.clone()]).ok_or(EditError::NoVarint { at })?;
            if says != span.len() as u64 {
                return Err(EditError::LengthMismatch {
                    at,
                    says,
                    span: span.len(),
                });
            }
            fields.push(LengthField { field, span });
        }
    }
    fields.sort_by_key(|f| f.span.len());
    Ok(fields)
}

/// One splice per length field whose span changes size, innermost first so outer lengths count the inner ones.
fn fix_lengths(fields: &[LengthField], edits: &[Splice]) -> Vec<Splice> {
    let mut fixes: Vec<Splice> = Vec::new();
    for f in fields {
        let touched = edits
            .iter()
            .any(|s| s.at < f.field.end && f.field.start < s.at + s.remove);
        if touched {
            continue;
        }
        let (inserted, removed) = edits
            .iter()
            .chain(&fixes)
            .filter(|s| f.span.start <= s.anchor.start && s.anchor.end <= f.span.end)
            .fold((0, 0), |(i, r), s| (i + s.insert.len(), r + s.remove));
        if inserted == removed {
            continue;
        }
        let len = f.span.len() + inserted - removed;
        fixes.push(Splice {
            at: f.field.start,
            remove: f.field.len(),
            insert: varint(len as u64),
            anchor: f.field.clone(),
        });
    }
    fixes
}

/// LEB128 bytes of `value`.
fn varint(mut value: u64) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            out.push(byte);
            return out;
        }
        out.push(byte | 0x80);
    }
}

fn read_varint(bytes: &[u8]) -> Option<u64> {
    let mut value = 0u64;
    for (i, byte) in bytes.iter().enumerate() {
        value |= u64::from(byte & 0x7f) << (7 * i);
        if byte & 0x80 == 0 {
            return (i + 1 == bytes.len()).then_some(value);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const POINT_V1: &str = "1701066c6179657231400104023002010100134202021a54";
    const PROP_F32_V1: &str =
        "2a01066c6179657231400204190376616c023002010100134202021a5400600102ff0110000104c3f54840";
    const ID_V2: &str = "1602066c6179657231100100100400542a290100080164";

    fn run(base: &str, edits: &Edits) -> Result<String, String> {
        let tile = hex::decode(base).unwrap();
        edits
            .apply(&tile)
            .map(|e| hex::encode(e.bytes))
            .map_err(|e| e.to_string())
    }

    fn fixed(base: &str, edits: &Edits) -> String {
        run(base, edits).unwrap()
    }

    #[test]
    fn set_varint_widens_and_fixes_the_layer_size() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().set_varint("layer[0]/feature_count", 300)
            ),
            "1702066c617965723110ac0200100400542a290100080164"
        );
    }

    #[test]
    fn set_varint_on_a_byte_length_fixes_only_the_layer_size() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().set_varint("layer[0]/column[0]/data/byte_length", 200)
            ),
            "1702066c6179657231100100100400542a29010008c80164"
        );
    }

    #[test]
    fn set_byte_keeps_every_length() {
        assert_eq!(
            fixed(
                POINT_V1,
                &Edits::default().set_byte("layer[0]/column_schema[0]/type", 0x05)
            ),
            "1701066c6179657231400105023002010100134202021a54"
        );
    }

    #[test]
    fn set_bytes_shrinks_the_layer_size() {
        assert_eq!(
            fixed(POINT_V1, &Edits::default().set_bytes("layer[0]/name", &[0])),
            "110100400104023002010100134202021a54"
        );
    }

    #[test]
    fn set_bytes_at_replaces_inside_the_region() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().set_bytes_at("layer[0]/name", 2, &[0x41, 0x42])
            ),
            "1602066c4142657231100100100400542a290100080164"
        );
    }

    #[test]
    fn set_bytes_at_past_the_region_end_is_an_error() {
        assert_eq!(
            run(
                ID_V2,
                &Edits::default().set_bytes_at("layer[0]/name", 6, &[0, 0])
            ),
            Err("layer[0]/name is shorter than 8 bytes".to_string())
        );
    }

    #[test]
    fn set_bits_changes_only_the_masked_bits() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().set_bits("layer[0]/layout", 0x0f, 0x0f)
            ),
            "1602066c617965723110010f100400542a290100080164"
        );
    }

    #[test]
    fn set_encoding_replaces_the_stream_encoding_byte() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().set_encoding("layer[0]/column[0]/data", 0x68)
            ),
            "1602066c6179657231100100100400542a290100680164"
        );
    }

    #[test]
    fn truncate_a_stream_fixes_its_byte_length_and_the_layer_size() {
        assert_eq!(
            fixed(
                PROP_F32_V1,
                &Edits::default().truncate("layer[0]/column[1]/data/data", 1)
            ),
            "2901066c6179657231400204190376616c023002010100134202021a5400600102ff0110000103c3f548"
        );
    }

    #[test]
    fn truncate_a_whole_stream_fixes_its_byte_length_and_the_layer_size() {
        assert_eq!(
            fixed(
                PROP_F32_V1,
                &Edits::default().truncate("layer[0]/column[1]/data", 1)
            ),
            "2901066c6179657231400204190376616c023002010100134202021a5400600102ff0110000103c3f548"
        );
    }

    #[test]
    fn keep_lengths_keeps_the_layer_size_of_a_truncated_layer() {
        assert_eq!(
            fixed(
                POINT_V1,
                &Edits::default().truncate("layer[0]", 1).keep_lengths()
            ),
            "1701066c6179657231400104023002010100134202021a"
        );
    }

    #[test]
    fn delete_fixes_the_layer_size() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default()
                    .set_varint("layer[0]/column_count", 0)
                    .delete("layer[0]/column[0]")
            ),
            "1202066c6179657231100100100400542a2900"
        );
    }

    #[test]
    fn insert_after_grows_the_layer_size() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().insert_after("layer[0]/column[0]", &[0xaa])
            ),
            "1702066c6179657231100100100400542a290100080164aa"
        );
    }

    #[test]
    fn insert_after_a_layer_appends_outside_it() {
        assert_eq!(
            fixed(ID_V2, &Edits::default().insert_after("layer[0]", &[0xaa])),
            "1602066c6179657231100100100400542a290100080164aa"
        );
    }

    #[test]
    fn duplicate_copies_the_region() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default()
                    .set_varint("layer[0]/column_count", 2)
                    .duplicate("layer[0]/column[0]")
            ),
            "1a02066c6179657231100100100400542a29020008016400080164"
        );
    }

    #[test]
    fn duplicate_a_stream_payload_fixes_its_byte_length() {
        assert_eq!(
            fixed(
                ID_V2,
                &Edits::default().duplicate("layer[0]/column[0]/data/data")
            ),
            "1702066c6179657231100100100400542a29010008026464"
        );
    }

    #[test]
    fn keep_lengths_leaves_the_layer_size_stale() {
        assert_eq!(
            run(
                ID_V2,
                &Edits::default()
                    .insert_after("layer[0]/column[0]", &[0xaa])
                    .keep_lengths()
            ),
            Ok("1602066c6179657231100100100400542a290100080164aa".to_string())
        );
    }

    #[test]
    fn unknown_label_is_an_error() {
        assert_eq!(
            run(ID_V2, &Edits::default().delete("layer[0]/colum[0]")),
            Err("no region `colum[0]` in path `layer[0]/colum[0]`".to_string())
        );
    }

    #[test]
    fn overlapping_edits_are_an_error() {
        assert_eq!(
            run(
                ID_V2,
                &Edits::default()
                    .delete("layer[0]/column[0]")
                    .set_byte("layer[0]/column[0]/type", 1)
            ),
            Err("edits overlap at offset 19".to_string())
        );
    }

    #[test]
    fn set_bits_on_a_wider_region_is_an_error() {
        assert_eq!(
            run(ID_V2, &Edits::default().set_bits("layer[0]/name", 0x01, 1)),
            Err("layer[0]/name is not one byte".to_string())
        );
    }

    #[test]
    fn varint_round_trips() {
        assert_eq!(varint(60_000_000), vec![0x80, 0x8e, 0xce, 0x1c]);
        assert_eq!(read_varint(&[0x80, 0x8e, 0xce, 0x1c]), Some(60_000_000));
    }
}
