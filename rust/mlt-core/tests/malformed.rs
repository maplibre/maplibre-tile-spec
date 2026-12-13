use std::path::Path;

use insta::assert_snapshot;
use mlt_core::{Decoder, MltResult, Parser};
use test_each_file::test_each_path;

test_each_path! { for ["mlt"] in "../test/malformed" as malformed => is_rejected }

const KNOWN_ACCEPTED: &[&str] = &[];

fn is_rejected([path]: [&Path; 1]) {
    let data = std::fs::read(path).unwrap();
    let name = fixture_name(path);
    if KNOWN_ACCEPTED.contains(&name.as_str()) {
        decode_tile(&data).expect("listed in KNOWN_ACCEPTED so it should decode, remove this");
        return;
    }
    let err = decode_tile(&data).unwrap_err();
    match name.as_str() {
        "0x01/linestring_vertex_count_overflow" => {
            assert_snapshot!(err, @"geometry[0]: vertex 1 out of bounds (count=1)");
        }
        "0x01/point_feature_count_overflow" => {
            assert_snapshot!(err, @"memory limit exceeded: limit=67108864, used=0, requested=480000000");
        }
        "0x01/polygon_ring_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/polygon_without_rings" => assert_snapshot!(err, @"geometry[0]: polygon has no rings"),
        "0x01/layer_name_empty" => assert_snapshot!(err, @"missing layer name"),
        "0x01/column_type_unassigned" => {
            assert_snapshot!(err, @"error parsing column type: code=5");
        }
        "0x01/vertex_encoding_unassigned" => {
            assert_snapshot!(err, @"error parsing logical technique: code=160");
        }
        "0x01/no_geometry_column" => {
            assert_snapshot!(err, @"missing geometry column in feature table");
        }
        "0x01/layer_size_past_tile_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 22 bytes)");
        }
        "0x01/f32_stream_shorter_than_count" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 3");
        }
        "0x02/feature_count_overflow" => {
            assert_snapshot!(err, @"memory limit exceeded: limit=67108864, used=0, requested=960000000");
        }
        "0x02/geometry_layout_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 geometry layout: code=15");
        }
        "0x02/two_id_columns" => {
            assert_snapshot!(err, @"duplicate value found where unique required");
        }
        "0x02/layer_trailing_bytes" => {
            assert_snapshot!(err, @"found 1 bytes after the expected end of layer");
        }
        "0x02/int_encoding_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x68");
        }
        name => panic!(r#"you need to add "{name}" => assert_snapshot!(err, @"{err}"),"#),
    }
}

fn decode_tile(data: &[u8]) -> MltResult<()> {
    let mut dec = Decoder::default();
    for layer in Parser::default().parse_layers(data)? {
        layer.into_tile(&mut dec)?;
    }
    Ok(())
}

fn fixture_name(path: &Path) -> String {
    let dir = path.parent().and_then(Path::file_name).unwrap();
    let stem = path.file_stem().unwrap();
    format!("{}/{}", dir.display(), stem.display())
}
