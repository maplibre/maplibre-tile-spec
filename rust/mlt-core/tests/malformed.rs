use std::path::Path;

use insta::assert_snapshot;
use mlt_core::{Decoder, MltResult, Parser};
use test_each_file::test_each_path;

test_each_path! { for ["mlt"] in "../test/malformed" as malformed => is_rejected }

fn is_rejected([path]: [&Path; 1]) {
    let data = std::fs::read(path).unwrap();
    let err = decode_tile(&data).unwrap_err();
    match fixture_name(path).as_str() {
        "0x01/linestring_vertex_count_overflow" => {
            assert_snapshot!(err, @"geometry[0]: vertex 1 out of bounds (count=1)");
        }
        "0x01/point_feature_count_overflow" => {
            assert_snapshot!(err, @"memory limit exceeded: limit=67108864, used=0, requested=480000000");
        }
        "0x01/polygon_ring_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/polygon_without_rings" => assert_snapshot!(err, @"geometry[0]: polygon has no rings"),
        name => panic!("{name} has no expected error, it is rejected with: {err}"),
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
