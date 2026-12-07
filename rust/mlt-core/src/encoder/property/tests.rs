use std::collections::HashSet;

use geo_types::Point;
use proptest::prelude::*;
use rstest::rstest;

use crate::encoder::SortStrategy::Unsorted;
use crate::encoder::model::{ExplicitEncoder, StagedLayer, StrEncoding};
use crate::encoder::optimizer::{Presence, PropertyTypedStats, SharedDictRole};
use crate::encoder::property::encode::write_prop;
use crate::encoder::{
    Codecs, Encoder, EncoderConfig, IntEncoder, LogicalEncoder, Network, PhysicalEncoder, Profile,
    StagedId, StagedProperty, StagedSharedDict, stage_tile,
};
use crate::test_helpers::{dec, parser};
use crate::{
    DictRange, Extent, GeometryValues, Layer, MltError, MltResult, PropValue, TileFeature,
    TileLayer,
};
// proptest_derive::Arbitrary is only derived for these types inside the crate
// under #[cfg(all(test, feature = "decoding", feature = "full-encoding"))], so we write the strategies by hand here.

fn arb_logical_encoder() -> impl Strategy<Value = LogicalEncoder> {
    prop_oneof![
        Just(LogicalEncoder::None),
        Just(LogicalEncoder::Delta),
        Just(LogicalEncoder::DeltaRle),
        Just(LogicalEncoder::Rle),
    ]
}

fn arb_physical_encoder() -> impl Strategy<Value = PhysicalEncoder> {
    prop_oneof![
        Just(PhysicalEncoder::None),
        Just(PhysicalEncoder::VarInt),
        Just(PhysicalEncoder::FastPFOR),
    ]
}

/// [`PhysicalEncoder`] variants that are valid for 64-bit integers
/// (i.e. everything except `FastPFOR`).
fn arb_physical_no_fastpfor() -> impl Strategy<Value = PhysicalEncoder> {
    prop_oneof![Just(PhysicalEncoder::None), Just(PhysicalEncoder::VarInt),]
}

fn arb_int_encoder() -> impl Strategy<Value = IntEncoder> {
    (arb_logical_encoder(), arb_physical_encoder())
        .prop_map(|(logical, physical)| IntEncoder::new(logical, physical))
}

/// [`IntEncoder`] strategy that excludes `FastPFOR`, which only handles 32-bit integers.
fn arb_int_encoder_no_fastpfor() -> impl Strategy<Value = IntEncoder> {
    (arb_logical_encoder(), arb_physical_no_fastpfor())
        .prop_map(|(logical, physical)| IntEncoder::new(logical, physical))
}

fn staged_len(staged: &StagedProperty) -> usize {
    match staged {
        StagedProperty::Bool(s) => s.values.len(),
        StagedProperty::I8(s) => s.values.len(),
        StagedProperty::U8(s) => s.values.len(),
        StagedProperty::I32(s) => s.values.len(),
        StagedProperty::U32(s) => s.values.len(),
        StagedProperty::I64(s) => s.values.len(),
        StagedProperty::U64(s) => s.values.len(),
        StagedProperty::F32(s) => s.values.len(),
        StagedProperty::F64(s) => s.values.len(),
        StagedProperty::OptBool(s) => s.presence.len(),
        StagedProperty::OptI8(s) => s.presence.len(),
        StagedProperty::OptU8(s) => s.presence.len(),
        StagedProperty::OptI32(s) => s.presence.len(),
        StagedProperty::OptU32(s) => s.presence.len(),
        StagedProperty::OptI64(s) => s.presence.len(),
        StagedProperty::OptU64(s) => s.presence.len(),
        StagedProperty::OptF32(s) => s.presence.len(),
        StagedProperty::OptF64(s) => s.presence.len(),
        StagedProperty::Str(s) | StagedProperty::OptStr(s) => s.lengths.len(),
        StagedProperty::SharedDict(s) => s.items.first().map_or(0, |i| i.ranges.len()),
    }
}

fn strs(vals: &[&str]) -> Vec<Option<String>> {
    vals.iter().map(|v| Some((*v).to_string())).collect()
}

fn opt_strs(vals: &[Option<&str>]) -> Vec<Option<String>> {
    vals.iter().map(|v| v.map(ToString::to_string)).collect()
}

fn presence<T>(values: &[Option<T>]) -> Presence {
    if values.iter().all(Option::is_some) {
        Presence::AllPresent
    } else {
        Presence::Mixed
    }
}

fn shared_dict_prop(name: &str, children: Vec<(String, Vec<Option<String>>)>) -> StagedProperty {
    let children = children.into_iter().map(|(suffix, values)| {
        let presence = presence(&values);
        (suffix, values, presence)
    });
    StagedProperty::SharedDict(StagedSharedDict::new(name, children).expect("build shared dict"))
}

type SharedDictChildren = Vec<(String, Vec<Option<String>>)>;

fn arb_shared_dict_children() -> impl Strategy<Value = (usize, SharedDictChildren)> {
    (1usize..20, 1usize..5usize).prop_flat_map(|(n, child_count)| {
        prop::collection::vec(
            (
                "[a-z]{1,6}",
                prop::collection::vec(prop::option::of("[a-zA-Z ]{0,20}"), n),
            ),
            child_count,
        )
        .prop_map(move |mut children| {
            if children
                .iter()
                .all(|(_, vals)| vals.iter().all(Option::is_none))
            {
                children[0].1[0] = Some(String::new());
            }
            (n, children)
        })
    })
}

/// Build a `(name, values)` pair for use as a [`shared_dict_prop`] column.
fn col(name: &str, values: Vec<Option<String>>) -> (String, Vec<Option<String>>) {
    (name.to_string(), values)
}

/// Shorthand for a non-null [`PropValue::Str`].
fn ps(s: &str) -> PropValue {
    PropValue::Str(Some(s.into()))
}

/// Create a [`GeometryValues`] with `n` degenerate point features at the origin.
fn n_point_geometry(n: usize) -> GeometryValues {
    let mut g = GeometryValues::default();
    for _ in 0..n {
        g.push_geom(&geo_types::Geometry::<i32>::Point(Point::new(0, 0)));
    }
    g
}

/// Encode `props` as a layer with matching point geometry and return the raw bytes.
fn encode_to_bytes(props: Vec<StagedProperty>) -> Vec<u8> {
    encode_to_bytes_explicit(props, ExplicitEncoder::all(IntEncoder::varint()))
}

/// Encode `props` with explicit encoder config and return the raw bytes.
fn encode_to_bytes_explicit(props: Vec<StagedProperty>, cfg: ExplicitEncoder) -> Vec<u8> {
    let n = props.iter().map(staged_len).max().unwrap_or(0);
    let layer = StagedLayer::new("test", 4096, StagedId::None, n_point_geometry(n), props).unwrap();
    let enc = Encoder::explicit(cfg);
    let mut codecs = Codecs::default();
    let enc = layer
        .encode_into(enc, &mut codecs)
        .expect("encoding failed");
    enc.into_layer_bytes().expect("into_layer_bytes failed")
}

/// Encode and immediately decode `props` into a [`TileLayer`] using auto varint encoding.
fn encode_and_tile(props: Vec<StagedProperty>) -> TileLayer {
    encode_and_tile_explicit(props, ExplicitEncoder::all(IntEncoder::varint()))
}

fn encode_and_tile_explicit(props: Vec<StagedProperty>, cfg: ExplicitEncoder) -> TileLayer {
    let bytes = encode_to_bytes_explicit(props, cfg);
    let (_, layer) = Layer::from_bytes(&bytes, &mut parser()).expect("layer parse failed");
    let Layer::Tag01(layer01) = layer else {
        panic!("expected Tag01 layer")
    };
    let mut d = dec();
    let parsed = layer01.decode_all(&mut d).expect("decode failed");
    parsed.into_tile(&mut d).expect("into_tile failed")
}

// Absent mode has no presence stream on the wire, so only all-Some inputs are
// valid for those variants.
macro_rules! integer_roundtrip_proptests {
    ($present:ident, $absent:ident, $variant:ident, $opt_fn:ident, $non_opt_fn:ident, $ty:ty, $int_encoder:expr) => {
        proptest! {
            #[test]
            fn $present(
                values in prop::collection::vec(prop::option::of(any::<$ty>()), 1..100),
                enc in $int_encoder,
            ) {
                // All-null columns are skipped in encoding; only test when at
                // least one value is present.
                prop_assume!(values.iter().any(Option::is_some));
                let tile = encode_and_tile_explicit(
                    vec![StagedProperty::$opt_fn("x", values.clone())],
                    ExplicitEncoder::all(enc),
                );
                prop_assert_eq!(tile.property_names(), &["x"]);
                for (i, ov) in values.into_iter().enumerate() {
                    prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::$variant(ov));
                }
            }

            #[test]
            fn $absent(
                values in prop::collection::vec(any::<$ty>(), 1..100),
                enc in $int_encoder,
            ) {
                let tile = encode_and_tile_explicit(
                    vec![StagedProperty::$non_opt_fn("x", values.clone())],
                    ExplicitEncoder::all(enc),
                );
                prop_assert_eq!(tile.property_names(), &["x"]);
                for (i, &v) in values.iter().enumerate() {
                    prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::$variant(Some(v)));
                }
            }
        }
    };
}

// i32, u32 - all physical encoders are valid.
integer_roundtrip_proptests!(
    i32_present,
    i32_absent,
    I32,
    opt_i32,
    i32,
    i32,
    arb_int_encoder()
);
integer_roundtrip_proptests!(
    u32_present,
    u32_absent,
    U32,
    opt_u32,
    u32,
    u32,
    arb_int_encoder()
);
// FastPFOR does not support 64-bit integers.
integer_roundtrip_proptests!(
    i64_present,
    i64_absent,
    I64,
    opt_i64,
    i64,
    i64,
    arb_int_encoder_no_fastpfor()
);
integer_roundtrip_proptests!(
    u64_present,
    u64_absent,
    U64,
    opt_u64,
    u64,
    u64,
    arb_int_encoder_no_fastpfor()
);

#[test]
fn bool_specific_values() {
    let values = vec![Some(true), None, Some(false), Some(true), None];
    let tile = encode_and_tile(vec![StagedProperty::opt_bool("active", values.clone())]);
    assert_eq!(tile.property_names(), &["active"]);
    for (i, ov) in values.into_iter().enumerate() {
        assert_eq!(&tile.features()[i].properties()[0], &PropValue::Bool(ov));
    }
}

proptest! {
    #[test]
    fn bool_roundtrip(
        values in prop::collection::vec(prop::option::of(any::<bool>()), 1..100),
    ) {
        // All-null columns are skipped; only test when at least one value is present.
        prop_assume!(values.iter().any(Option::is_some));
        let tile = encode_and_tile(vec![StagedProperty::opt_bool("flag", values.clone())]);
        prop_assert_eq!(tile.property_names(), &["flag"]);
        for (i, ov) in values.into_iter().enumerate() {
            prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::Bool(ov));
        }
    }
}

// NaN is excluded because NaN != NaN.
proptest! {
    #[test]
    fn f32_roundtrip(
        values in prop::collection::vec(
            prop::option::of(any::<f32>().prop_filter("no NaN", |f| !f.is_nan())),
            1..100,
        ),
    ) {
        // All-null columns are skipped; only test when at least one value is present.
        prop_assume!(values.iter().any(Option::is_some));
        let tile = encode_and_tile(vec![StagedProperty::opt_f32("score", values.clone())]);
        prop_assert_eq!(tile.property_names(), &["score"]);
        for (i, ov) in values.into_iter().enumerate() {
            prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::F32(ov));
        }
    }

    #[test]
    fn f64_roundtrip(
        values in prop::collection::vec(
            prop::option::of(any::<f64>().prop_filter("no NaN", |f| !f.is_nan())),
            1..100,
        ),
    ) {
        // All-null columns are skipped; only test when at least one value is present.
        prop_assume!(values.iter().any(Option::is_some));
        let tile = encode_and_tile(vec![StagedProperty::opt_f64("score", values.clone())]);
        prop_assert_eq!(tile.property_names(), &["score"]);
        for (i, ov) in values.into_iter().enumerate() {
            prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::F64(ov));
        }
    }
}

#[test]
fn str_scalar_with_nulls() {
    let values = opt_strs(&[Some("Berlin"), None, Some("Hamburg"), None]);
    let tile = encode_and_tile(vec![StagedProperty::opt_str("city", values.clone())]);
    assert_eq!(tile.property_names(), &["city"]);
    for (i, ov) in values.into_iter().enumerate() {
        assert_eq!(
            &tile.features()[i].properties()[0],
            &PropValue::Str(ov.map(Into::into))
        );
    }
}

#[test]
fn str_scalar_empty() {
    // Staging an empty column is a no-op at the staging layer (build_scalar_column
    // never produces empty StagedProperty::str; this test exercises the case where
    // a tile has zero features - the round-trip must not panic).
    let tile = encode_and_tile(vec![StagedProperty::str(
        "unused",
        std::iter::empty::<&str>(),
    )]);
    // Zero features -> zero properties should be visible after decoding
    assert_eq!(tile.features(), [] as [TileFeature; 0]);
}

proptest! {
    #[test]
    fn str_scalar_roundtrip_non_null(
        values in prop::collection::vec("[a-zA-Z0-9 ]{0,30}", 1..50),
    ) {
        let tile = encode_and_tile(vec![StagedProperty::str("name", values.clone())]);
        prop_assert_eq!(tile.property_names(), &["name"]);
        for (i, v) in values.into_iter().enumerate() {
            prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::Str(Some(v.into())));
        }
    }

    #[test]
    fn str_scalar_roundtrip_with_nulls(
        values in prop::collection::vec(prop::option::of("[a-zA-Z0-9 ]{0,30}"), 1..50),
    ) {
        prop_assume!(values.iter().any(Option::is_some));
        let tile = encode_and_tile(vec![StagedProperty::opt_str("name", values.clone())]);
        prop_assert_eq!(tile.property_names(), &["name"]);
        for (i, ov) in values.into_iter().enumerate() {
            prop_assert_eq!(&tile.features()[i].properties()[0], &PropValue::Str(ov.map(Into::into)));
        }
    }
}

#[test]
fn fsst_scalar_string_roundtrip() {
    let values = ["Berlin", "Brandenburg", "Bremen", "Braunschweig"];
    let tile = encode_and_tile_explicit(
        vec![StagedProperty::str("name", values)],
        ExplicitEncoder::all_with_str(IntEncoder::plain(), StrEncoding::Fsst),
    );
    assert_eq!(tile.property_names(), &["name"]);
    for (i, s) in values.iter().enumerate() {
        assert_eq!(
            &tile.features()[i].properties()[0],
            &PropValue::Str(Some((*s).into()))
        );
    }
}

/// Encode `props` through the auto path (no explicit encoder) under `cfg`.
fn encode_to_bytes_auto(props: Vec<StagedProperty>, cfg: EncoderConfig) -> Vec<u8> {
    let n = props.iter().map(staged_len).max().unwrap_or(0);
    let layer = StagedLayer {
        name: "test".into(),
        extent: Extent::new(4096).unwrap(),
        id: StagedId::None,
        geometry: n_point_geometry(n),
        properties: props,
        #[cfg(feature = "unstable-v2")]
        m_values: vec![],
        #[cfg(feature = "unstable-v2")]
        nested: vec![],
    };
    let enc = Encoder::new(cfg);
    let mut codecs = Codecs::default();
    let enc = layer
        .encode_into(enc, &mut codecs)
        .expect("encoding failed");
    enc.into_layer_bytes().expect("into_layer_bytes failed")
}

/// Regression: `EncoderConfig::allow_fsst` must actually gate `FSST` selection in the auto path.
/// Previously the flag was dead - `FSST` was always competed, so toggling it changed nothing.
#[test]
fn allow_fsst_gates_fsst_selection() {
    // High-cardinality strings with a shared prefix.
    // Dictionary dedup can't help since all are distinct.
    // FSST exploits the shared redundancy, so it wins when allowed.
    let values: Vec<String> = (0..400u32)
        .map(|i| format!("highway_segment_identifier_{i:08}"))
        .collect();
    let col = || StagedProperty::str("name", values.iter().map(String::as_str));

    let on = EncoderConfig::from_profile(Profile::Native(Network::Cellular4G)).with_fsst(true);
    let off = EncoderConfig::from_profile(Profile::Native(Network::Cellular4G)).with_fsst(false);

    let bytes_on = encode_to_bytes_auto(vec![col()], on);
    let bytes_off = encode_to_bytes_auto(vec![col()], off);

    assert!(
        bytes_on.len() < bytes_off.len(),
        "FSST should shrink output when allowed: on={} off={}",
        bytes_on.len(),
        bytes_off.len()
    );
}

/// Round-trip a two-column `SharedDict` with auto encoders and check all feature values.
fn check_two_col_dict(
    name: &str,
    s1: &str,
    vals1: Vec<Option<String>>,
    s2: &str,
    vals2: Vec<Option<String>>,
) {
    let tile = encode_and_tile(vec![shared_dict_prop(
        name,
        vec![col(s1, vals1.clone()), col(s2, vals2.clone())],
    )]);
    assert_eq!(
        tile.property_names(),
        vec![format!("{name}{s1}"), format!("{name}{s2}")]
    );
    for (i, (v1, v2)) in vals1.into_iter().zip(vals2).enumerate() {
        assert_eq!(
            &tile.features()[i].properties()[0],
            &PropValue::Str(v1.map(Into::into))
        );
        assert_eq!(
            &tile.features()[i].properties()[1],
            &PropValue::Str(v2.map(Into::into))
        );
    }
}

#[test]
fn fsst_struct_shared_dict_roundtrip() {
    check_two_col_dict(
        "name",
        ":de",
        strs(&["Berlin", "München", "Köln"]),
        ":en",
        strs(&["Berlin", "Munich", "Cologne"]),
    );
}

#[test]
fn struct_with_nulls() {
    check_two_col_dict(
        "name",
        ":de",
        opt_strs(&[Some("Berlin"), Some("München"), None]),
        ":en",
        opt_strs(&[Some("Berlin"), None, Some("London")]),
    );
}

#[test]
fn struct_shared_dict_inline_ranges_track_nulls_and_empty_strings() {
    // This test validates internal range bookkeeping in StagedSharedDict -
    // not the byte encoding pipeline - so it inspects the staged form directly.
    let dict = StagedSharedDict::new(
        "name",
        vec![
            (
                ":de",
                opt_strs(&[Some(""), None, Some("Berlin")]),
                Presence::Mixed,
            ),
            (
                ":en",
                opt_strs(&[Some(""), Some("Berlin"), Some("")]),
                Presence::AllPresent,
            ),
        ],
    )
    .unwrap();
    let corpus = dict.corpus();
    let [de, en] = dict.items.as_slice() else {
        panic!("expected exactly 2 items");
    };

    // de: [Some(""), None, Some("Berlin")]
    assert_ne!(de.ranges[0], DictRange::NULL);
    assert_eq!(de.ranges[0].start, de.ranges[0].end); // empty string: zero-length span
    assert_eq!(de.ranges[1], DictRange::NULL); // null entry
    assert_ne!(de.ranges[2], DictRange::NULL);
    let start: usize = de.ranges[2].start.try_into().unwrap();
    let end: usize = de.ranges[2].end.try_into().unwrap();
    assert_eq!(&corpus[start..end], "Berlin");

    // en: [Some(""), Some("Berlin"), Some("")]
    assert_ne!(en.ranges[0], DictRange::NULL);
    assert_eq!(en.ranges[0].start, en.ranges[0].end); // empty string: zero-length span
    assert_eq!(en.ranges[1], de.ranges[2]); // same deduped span for "Berlin"
    assert_ne!(en.ranges[2], DictRange::NULL);
    assert_eq!(en.ranges[2].start, en.ranges[2].end); // empty string: zero-length span
}

#[test]
fn struct_no_nulls() {
    check_two_col_dict(
        "name",
        ":de",
        strs(&["Berlin", "München", "Hamburg"]),
        ":en",
        strs(&["Berlin", "Munich", "Hamburg"]),
    );
}

#[test]
fn struct_shared_dict_deduplication() {
    check_two_col_dict(
        "name",
        ":de",
        strs(&["Berlin", "Berlin"]),
        ":en",
        strs(&["Berlin", "London"]),
    );
}

#[test]
fn struct_mixed_with_scalars() {
    let tile = encode_and_tile(vec![
        StagedProperty::opt_u32("population", vec![Some(3_748_000), Some(1_787_000_u32)]),
        shared_dict_prop(
            "name:",
            vec![
                col("de", strs(&["Berlin", "Hamburg"])),
                col("en", strs(&["Berlin", "Hamburg"])),
            ],
        ),
        StagedProperty::opt_u32("rank", vec![Some(1_u32), Some(2)]),
    ]);

    assert_eq!(
        tile.property_names(),
        vec!["population", "name:de", "name:en", "rank"]
    );
    assert_eq!(tile.features().len(), 2);
    assert_eq!(
        tile.features()[0].properties(),
        vec![
            PropValue::U32(Some(3_748_000)),
            ps("Berlin"),
            ps("Berlin"),
            PropValue::U32(Some(1))
        ]
    );
    assert_eq!(
        tile.features()[1].properties(),
        vec![
            PropValue::U32(Some(1_787_000)),
            ps("Hamburg"),
            ps("Hamburg"),
            PropValue::U32(Some(2))
        ]
    );
}

#[test]
fn two_struct_groups_with_scalar_between() {
    let tile = encode_and_tile(vec![
        shared_dict_prop(
            "name:",
            vec![
                col("de", strs(&["Berlin", "Hamburg"])),
                col("en", strs(&["Berlin", "Hamburg"])),
            ],
        ),
        StagedProperty::opt_u32("population", vec![Some(3_748_000_u32), Some(1_787_000)]),
        shared_dict_prop(
            "label:",
            vec![
                col("de", strs(&["BE", "HH"])),
                col("en", strs(&["BER", "HAM"])),
            ],
        ),
    ]);

    assert_eq!(
        tile.property_names(),
        vec!["name:de", "name:en", "population", "label:de", "label:en"]
    );
    assert_eq!(tile.features().len(), 2);
    assert_eq!(
        tile.features()[0].properties(),
        vec![
            ps("Berlin"),
            ps("Berlin"),
            PropValue::U32(Some(3_748_000)),
            ps("BE"),
            ps("BER")
        ]
    );
    assert_eq!(
        tile.features()[1].properties(),
        vec![
            ps("Hamburg"),
            ps("Hamburg"),
            PropValue::U32(Some(1_787_000)),
            ps("HH"),
            ps("HAM")
        ]
    );
}

#[test]
fn lazy_layer01_iterate_prop_names_returns_column_names() {
    // Encode a layer with a scalar column and a two-key SharedDict column.
    let bytes = encode_to_bytes(vec![
        StagedProperty::opt_u32("pop", vec![Some(1_000_u32), Some(2_000)]),
        shared_dict_prop(
            "addr:",
            vec![
                col("city", strs(&["Berlin", "Rome"])),
                col("zip", strs(&["10115", "00100"])),
            ],
        ),
    ]);

    // Parse as a lazy Layer01 - no column data decoded yet.
    let (_, layer) = Layer::from_bytes(&bytes, &mut parser()).expect("parse failed");
    let Layer::Tag01(layer) = layer else {
        panic!("expected Tag01 layer")
    };

    let names: Vec<String> = layer.iterate_prop_names().map(|n| n.to_string()).collect();
    assert_eq!(names, ["pop", "addr:city", "addr:zip"]);
}

proptest! {
    #[test]
    fn struct_roundtrip(
        struct_name in "[a-z]{1,8}",
        input in arb_shared_dict_children(),
    ) {
        let (n, children) = input;
        let mut seen_names = HashSet::new();
        prop_assume!(children
            .iter()
            .all(|(suffix, _)| seen_names.insert(format!("{struct_name}{suffix}"))));
        let staged_children = children.iter().map(|(suffix, values)| {
            let presence = presence(values);
            (suffix.clone(), values.clone(), presence)
        });
        let staged = StagedProperty::SharedDict(
            StagedSharedDict::new(&struct_name, staged_children).expect("build shared dict"),
        );
        let tile = encode_and_tile(vec![staged]);

        let expected_names: Vec<String> = children
            .iter()
            .map(|(suffix, _)| format!("{struct_name}{suffix}"))
            .collect();
        prop_assert_eq!(tile.property_names(), &expected_names);
        prop_assert_eq!(tile.features().len(), n);

        for (feat_idx, feat) in tile.features().iter().enumerate() {
            for (col_idx, (_, values)) in children.iter().enumerate() {
                prop_assert_eq!(
                    &feat.properties()[col_idx],
                    &PropValue::Str(values[feat_idx].clone().map(Into::into))
                );
            }
        }
    }
}

/// Build a [`TileLayer`] from heterogeneous column data (one `Vec<PropValue>` per column).
fn tile_from_cols(cols: &[(&str, Vec<PropValue>)]) -> TileLayer {
    try_tile_from_cols(cols).unwrap()
}

/// Fallible variant of [`tile_from_cols`] for tests that exercise layer validation.
fn try_tile_from_cols(cols: &[(&str, Vec<PropValue>)]) -> MltResult<TileLayer> {
    let n = cols.first().map_or(0, |(_, v)| v.len());
    let property_names = cols.iter().map(|(name, _)| (*name).to_string()).collect();
    let geom = geo_types::Geometry::<i32>::Point(Point::new(0, 0));
    let features = (0..n)
        .map(|i| TileFeature {
            id: None,
            geometry: geom.clone(),
            properties: cols.iter().map(|(_, vals)| vals[i].clone()).collect(),
            #[cfg(feature = "unstable-v2")]
            m_values: vec![],
            #[cfg(feature = "unstable-v2")]
            nested: vec![],
            #[cfg(feature = "unstable-v2")]
            z: Vec::new(),
            #[cfg(feature = "unstable-v2")]
            triangles: None,
        })
        .collect();
    TileLayer::from_parts("test", 4096, property_names, features)
}

fn tile_from_cols_with_ids(ids: &[Option<u64>], cols: &[(&str, Vec<PropValue>)]) -> TileLayer {
    let layer = tile_from_cols(cols);
    let features = layer
        .features
        .into_iter()
        .zip(ids.iter().copied())
        .map(|(feature, id)| TileFeature { id, ..feature })
        .collect();
    TileLayer::from_parts("test", 4096, layer.property_names, features).unwrap()
}

fn tile_from_ids(ids: &[Option<u64>]) -> TileLayer {
    let geom = geo_types::Geometry::<i32>::Point(Point::new(0, 0));
    TileLayer::from_parts(
        "test",
        4096,
        vec![],
        ids.iter()
            .map(|&id| TileFeature {
                id,
                geometry: geom.clone(),
                properties: vec![],
                #[cfg(feature = "unstable-v2")]
                m_values: vec![],
                #[cfg(feature = "unstable-v2")]
                nested: vec![],
                #[cfg(feature = "unstable-v2")]
                z: Vec::new(),
                #[cfg(feature = "unstable-v2")]
                triangles: None,
            })
            .collect(),
    )
    .unwrap()
}

/// Convert a `&[&str]` slice into a column of `PropValue::Str` values.
fn str_vals(values: &[&str]) -> Vec<PropValue> {
    values
        .iter()
        .map(|s| PropValue::Str(Some((*s).into())))
        .collect()
}

#[test]
fn staging_uses_id_presence_analysis() {
    let all_present = tile_from_ids(&[Some(1), Some(2), Some(3)]);
    let analysis = all_present.analyze(false).unwrap();
    let id = analysis.id.as_ref().expect("ID analysis");
    assert!(id.stats.values_fit_u32());
    let curve_params = all_present.curve_params();

    let staged = StagedLayer::from_tile(&all_present, Unsorted, &analysis, false, curve_params);
    assert!(matches!(staged.id(), StagedId::U32(_)));

    let mixed = tile_from_ids(&[Some(1), None, Some(3)]);
    let analysis = mixed.analyze(false).unwrap();
    let id = analysis.id.as_ref().expect("ID analysis");
    assert!(id.stats.values_fit_u32());
    let curve_params = mixed.curve_params();

    let staged = StagedLayer::from_tile(&mixed, Unsorted, &analysis, false, curve_params);
    assert!(matches!(staged.id(), StagedId::OptU32(_)));

    let large = tile_from_ids(&[Some(u64::from(u32::MAX) + 1), None, Some(3)]);
    let analysis = large.analyze(false).unwrap();
    let id = analysis.id.as_ref().expect("ID analysis");
    assert!(!id.stats.values_fit_u32());
    let curve_params = large.curve_params();

    let staged = StagedLayer::from_tile(&large, Unsorted, &analysis, false, curve_params);
    assert!(matches!(staged.id(), StagedId::OptU64(_)));

    let all_null = tile_from_ids(&[None, None, None]);
    let analysis = all_null.analyze(false).unwrap();
    assert_eq!(analysis.id, None);
    let curve_params = all_null.curve_params();

    let staged = StagedLayer::from_tile(&all_null, Unsorted, &analysis, false, curve_params);
    assert!(matches!(staged.id(), StagedId::None));
}

fn stage_single_prop(name: &str, values: Vec<PropValue>) -> StagedProperty {
    let tile = tile_from_cols(&[(name, values)]);
    let analysis = tile.analyze(false).unwrap();
    let curve_params = tile.curve_params();
    let mut staged = StagedLayer::from_tile(&tile, Unsorted, &analysis, false, curve_params)
        .properties()
        .to_vec();
    assert_eq!(staged.len(), 1, "expected exactly one staged property");
    staged.pop().unwrap()
}

#[expect(
    clippy::wildcard_enum_match_arm,
    reason = "only integer kinds are named"
)]
fn staged_kind(p: &StagedProperty) -> &'static str {
    match p {
        StagedProperty::U32(_) => "U32",
        StagedProperty::OptU32(_) => "OptU32",
        StagedProperty::I32(_) => "I32",
        StagedProperty::OptI32(_) => "OptI32",
        StagedProperty::U64(_) => "U64",
        StagedProperty::OptU64(_) => "OptU64",
        StagedProperty::I64(_) => "I64",
        StagedProperty::OptI64(_) => "OptI64",
        _ => panic!("unexpected staged kind"),
    }
}

#[rstest]
#[case(vec![PropValue::I64(Some(1_782_397_800)), PropValue::I64(Some(0))], "U32")]
#[case(vec![PropValue::U64(Some(0)), PropValue::U64(Some(u64::from(u32::MAX)))], "U32")]
#[case(vec![PropValue::I64(Some(-5)), PropValue::I64(Some(2))], "I32")]
#[case(vec![PropValue::I64(None), PropValue::I64(Some(1_782_397_800))], "OptU32")]
#[case(vec![PropValue::I64(None), PropValue::I64(Some(-5))], "OptI32")]
#[case(vec![PropValue::U64(Some(0)), PropValue::U64(Some(u64::from(u32::MAX) + 1))], "U64")]
#[case(vec![PropValue::I64(Some(i64::from(i32::MIN) - 1)), PropValue::I64(Some(0))], "I64")]
#[case(vec![PropValue::I64(Some(i64::from(u32::MAX) + 1)), PropValue::I64(Some(0))], "I64")]
fn staging_narrows_64bit_columns_to_smallest_fitting_type(
    #[case] values: Vec<PropValue>,
    #[case] expected: &str,
) {
    assert_eq!(staged_kind(&stage_single_prop("c", values)), expected);
}

#[test]
fn narrowed_property_column_round_trips_values() {
    let ts = 1_782_397_800_i64;
    let tile = tile_from_cols(&[(
        "ts",
        vec![
            PropValue::I64(Some(ts)),
            PropValue::I64(Some(ts + 60)),
            PropValue::I64(Some(0)),
        ],
    )]);
    let bytes = tile
        .encode(EncoderConfig::from_profile(Profile::Native(
            Network::Cellular4G,
        )))
        .unwrap();

    let (_, layer) = Layer::from_bytes(&bytes, &mut parser()).expect("layer parse failed");
    let Layer::Tag01(layer01) = layer else {
        panic!("expected Tag01 layer")
    };
    let mut d = dec();
    let decoded = layer01
        .decode_all(&mut d)
        .expect("decode failed")
        .into_tile(&mut d)
        .expect("into_tile failed");

    assert_eq!(decoded.property_names(), &["ts"]);
    assert_eq!(
        decoded.features()[0].properties()[0],
        PropValue::U32(Some(u32::try_from(ts).unwrap()))
    );
    assert_eq!(
        decoded.features()[1].properties()[0],
        PropValue::U32(Some(u32::try_from(ts + 60).unwrap()))
    );
    assert_eq!(
        decoded.features()[2].properties()[0],
        PropValue::U32(Some(0))
    );
}

#[test]
fn analyze_layer_classifies_id_and_property_presence() {
    let tile = tile_from_cols_with_ids(
        &[Some(1), None, Some(3)],
        &[
            (
                "all_present",
                [1u32, 2, 3]
                    .iter()
                    .map(|&v| PropValue::U32(Some(v)))
                    .collect(),
            ),
            (
                "mixed",
                vec![
                    PropValue::Bool(Some(true)),
                    PropValue::Bool(None),
                    PropValue::Bool(Some(false)),
                ],
            ),
            (
                "all_null",
                vec![
                    PropValue::Str(None),
                    PropValue::Str(None),
                    PropValue::Str(None),
                ],
            ),
        ],
    );

    let analysis = tile.analyze(true).unwrap();

    let id = analysis.id.as_ref().expect("ID analysis");
    assert_eq!(id.presence, Presence::SameAsProp(1));
    assert_eq!(id.stats, PropertyTypedStats::Unsigned { min: 1, max: 3 });
    assert_eq!(analysis.properties[0].presence, Presence::AllPresent);
    assert_eq!(
        analysis.properties[0].stats,
        PropertyTypedStats::Unsigned { min: 1, max: 3 }
    );
    assert_eq!(analysis.properties[1].presence, Presence::Mixed);
    assert_eq!(analysis.properties[1].stats, PropertyTypedStats::Bool);
    assert_eq!(analysis.properties[2].presence, Presence::AllNull);
    assert_eq!(analysis.properties[2].stats, PropertyTypedStats::None);
}

#[test]
fn analyze_layer_records_matching_property_presence_as_aliases() {
    let tile = tile_from_cols_with_ids(
        &[Some(1), None, Some(3), None],
        &[
            (
                "a",
                vec![
                    PropValue::U32(Some(1)),
                    PropValue::U32(None),
                    PropValue::U32(Some(3)),
                    PropValue::U32(None),
                ],
            ),
            (
                "b",
                vec![
                    PropValue::Bool(Some(true)),
                    PropValue::Bool(None),
                    PropValue::Bool(Some(false)),
                    PropValue::Bool(None),
                ],
            ),
            (
                "c",
                vec![
                    PropValue::Str(None),
                    PropValue::Str(Some("x".into())),
                    PropValue::Str(Some("y".into())),
                    PropValue::Str(None),
                ],
            ),
            (
                "d",
                vec![
                    PropValue::I32(Some(1)),
                    PropValue::I32(Some(2)),
                    PropValue::I32(Some(3)),
                    PropValue::I32(Some(4)),
                ],
            ),
            (
                "e",
                vec![
                    PropValue::F64(None),
                    PropValue::F64(Some(1.0)),
                    PropValue::F64(Some(2.0)),
                    PropValue::F64(None),
                ],
            ),
            (
                "f",
                vec![
                    PropValue::F32(None),
                    PropValue::F32(None),
                    PropValue::F32(None),
                    PropValue::F32(None),
                ],
            ),
        ],
    );

    let analysis = tile.analyze(false).unwrap();

    assert_eq!(
        analysis.id.as_ref().expect("ID analysis").presence,
        Presence::SameAsProp(0)
    );
    assert_eq!(analysis.properties[0].presence, Presence::Mixed);
    assert_eq!(analysis.properties[1].presence, Presence::SameAsProp(0));
    assert_eq!(analysis.properties[2].presence, Presence::Mixed);
    assert_eq!(analysis.properties[3].presence, Presence::AllPresent);
    assert_eq!(analysis.properties[4].presence, Presence::SameAsProp(2));
    assert_eq!(analysis.properties[5].presence, Presence::AllNull);
}

#[test]
fn analyze_layer_tracks_typed_property_stats() {
    let tile = tile_from_cols(&[
        (
            "small_u64",
            vec![
                PropValue::U64(Some(0)),
                PropValue::U64(Some(u64::from(u32::MAX))),
            ],
        ),
        (
            "large_u64",
            vec![
                PropValue::U64(Some(0)),
                PropValue::U64(Some(u64::from(u32::MAX) + 1)),
            ],
        ),
        (
            "negative_i64",
            vec![PropValue::I64(Some(-1)), PropValue::I64(Some(2))],
        ),
        (
            "names",
            vec![
                PropValue::Str(Some("a".into())),
                PropValue::Str(Some("abcd".into())),
            ],
        ),
    ]);

    let analysis = tile.analyze(false).unwrap();

    assert_eq!(
        analysis.properties[0].stats,
        PropertyTypedStats::Unsigned {
            min: 0,
            max: u64::from(u32::MAX)
        }
    );
    assert!(analysis.properties[0].stats.values_fit_u32());
    assert_eq!(
        analysis.properties[1].stats,
        PropertyTypedStats::Unsigned {
            min: 0,
            max: u64::from(u32::MAX) + 1
        }
    );
    assert!(!analysis.properties[1].stats.values_fit_u32());
    assert_eq!(
        analysis.properties[2].stats,
        PropertyTypedStats::Signed { min: -1, max: 2 }
    );
    assert!(!analysis.properties[2].stats.values_fit_u32());
    assert_eq!(
        analysis.properties[3].stats,
        PropertyTypedStats::String {
            shared_dict: SharedDictRole::None
        }
    );
}

#[rstest]
#[case(vec![PropValue::I8(Some(1)), PropValue::I32(Some(2))])]
#[case(vec![PropValue::I8(Some(1)), PropValue::I64(Some(2))])]
#[case(vec![PropValue::I32(Some(1)), PropValue::I64(Some(2))])]
#[case(vec![PropValue::U8(Some(1)), PropValue::U32(Some(2))])]
#[case(vec![PropValue::U8(Some(1)), PropValue::U64(Some(2))])]
#[case(vec![PropValue::U32(Some(1)), PropValue::U64(Some(2))])]
#[case(vec![PropValue::I8(None), PropValue::I32(Some(2))])]
#[case(vec![PropValue::I8(Some(1)), PropValue::I64(None)])]
#[case(vec![PropValue::I32(None), PropValue::I64(Some(2))])]
#[case(vec![PropValue::U8(None), PropValue::U32(Some(2))])]
#[case(vec![PropValue::U8(Some(1)), PropValue::U64(None)])]
#[case(vec![PropValue::U32(None), PropValue::U64(Some(2))])]
#[case(vec![PropValue::F32(Some(1.0)), PropValue::F64(Some(2.0))])]
#[case(vec![PropValue::F32(None), PropValue::F64(Some(2.0))])]
#[case(vec![PropValue::F32(Some(1.0)), PropValue::F64(None)])]
#[case(vec![PropValue::U32(None), PropValue::Str(Some("x".into()))])]
fn tile_layer_rejects_property_type_coercions(#[case] values: Vec<PropValue>) {
    assert!(matches!(
        try_tile_from_cols(&[("mixed", values)]),
        Err(MltError::PropertyKindMismatch { index: 0, .. })
    ));
}

#[rstest]
#[case(
    vec![PropValue::Bool(None), PropValue::Bool(Some(true))],
    PropertyTypedStats::Bool
)]
#[case(
    vec![PropValue::I8(None), PropValue::I8(Some(-1))],
    PropertyTypedStats::Signed { min: -1, max: -1 }
)]
#[case(
    vec![PropValue::U8(None), PropValue::U8(Some(1))],
    PropertyTypedStats::Unsigned { min: 1, max: 1 }
)]
#[case(
    vec![PropValue::I32(None), PropValue::I32(Some(-2))],
    PropertyTypedStats::Signed { min: -2, max: -2 }
)]
#[case(
    vec![PropValue::U32(None), PropValue::U32(Some(2))],
    PropertyTypedStats::Unsigned { min: 2, max: 2 }
)]
#[case(
    vec![PropValue::I64(None), PropValue::I64(Some(-3))],
    PropertyTypedStats::Signed { min: -3, max: -3 }
)]
#[case(
    vec![PropValue::U64(None), PropValue::U64(Some(3))],
    PropertyTypedStats::Unsigned { min: 3, max: 3 }
)]
#[case(
    vec![PropValue::F32(None), PropValue::F32(Some(1.0))],
    PropertyTypedStats::F32
)]
#[case(
    vec![PropValue::F64(None), PropValue::F64(Some(1.0))],
    PropertyTypedStats::F64
)]
#[case(
    vec![PropValue::Str(None), PropValue::Str(Some("x".into()))],
    PropertyTypedStats::String {
        shared_dict: SharedDictRole::None,
    }
)]
fn analyze_layer_accepts_typed_nulls_matching_column_type(
    #[case] values: Vec<PropValue>,
    #[case] expected_stats: PropertyTypedStats,
) {
    let tile = tile_from_cols(&[("typed_null", values)]);
    let analysis = tile.analyze(false).unwrap();
    assert_eq!(analysis.properties[0].presence, Presence::Mixed);
    assert_eq!(analysis.properties[0].stats, expected_stats);
}

#[test]
fn staging_uses_presence_analysis_for_scalar_variants_and_skips_all_null() {
    let tile = tile_from_cols(&[
        (
            "all_present",
            [1u32, 2, 3]
                .iter()
                .map(|&v| PropValue::U32(Some(v)))
                .collect(),
        ),
        (
            "mixed",
            vec![
                PropValue::Bool(Some(true)),
                PropValue::Bool(None),
                PropValue::Bool(Some(false)),
            ],
        ),
        (
            "all_null",
            vec![
                PropValue::Str(None),
                PropValue::Str(None),
                PropValue::Str(None),
            ],
        ),
    ]);

    let staged = stage_tile(&tile, Unsorted, false, false);

    assert_eq!(staged.properties().len(), 2);
    assert!(matches!(staged.properties()[0], StagedProperty::U32(_)));
    assert!(matches!(staged.properties()[1], StagedProperty::OptBool(_)));
}

#[test]
fn analyze_layer_records_shared_dict_roles_by_property_index() {
    let vocab = &["Alice", "Bob", "Carol", "Dave"];
    let tile = tile_from_cols(&[("name:en", str_vals(vocab)), ("name:de", str_vals(vocab))]);

    let analysis = tile.analyze(true).unwrap();

    let SharedDictRole::Owner(prefix) = analysis.properties[0].stats.shared_dict() else {
        panic!("first string column should own the shared dictionary");
    };
    assert_eq!(prefix, "name:");
    assert_eq!(
        analysis.properties[1].stats.shared_dict(),
        SharedDictRole::Member(0)
    );
}

#[test]
fn no_nulls_produces_encoded_output() {
    let props = vec![StagedProperty::u32("pop", vec![1, 2, 3])];
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let mut codecs = Codecs::default();
    for prop in props {
        write_prop(&prop, &mut enc, &mut codecs).unwrap();
    }
    assert!(
        !enc.meta().is_empty(),
        "non-null column should write one column"
    );
}

#[rstest]
#[case::i8(StagedProperty::i8("x", vec![1]))]
#[case::opt_i8(StagedProperty::opt_i8("x", vec![Some(1)]))]
#[case::u8(StagedProperty::u8("x", vec![1]))]
#[case::opt_u8(StagedProperty::opt_u8("x", vec![Some(1)]))]
fn eight_bit_column_is_rejected_in_v1(#[case] prop: StagedProperty) {
    let err = write_prop(
        &prop,
        &mut Encoder::new(EncoderConfig::from_profile(Profile::Native(
            Network::Cellular4G,
        ))),
        &mut Codecs::default(),
    )
    .unwrap_err();
    assert!(matches!(err, MltError::EightBitNeedsV2(name) if name == "x"));
}

#[test]
fn all_nulls_encodes_without_error() {
    let props = vec![StagedProperty::opt_i32("x", vec![None, None, None])];
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let mut codecs = Codecs::default();
    for prop in props {
        write_prop(&prop, &mut enc, &mut codecs).unwrap();
    }
}

#[test]
fn sequential_u32_encodes_successfully() {
    let props = vec![StagedProperty::u32("id", (0u32..1_000).collect())];
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let mut codecs = Codecs::default();
    for prop in props {
        write_prop(&prop, &mut enc, &mut codecs).unwrap();
    }
    assert_ne!(enc.meta(), [] as [u8; 0]);
}

#[test]
fn constant_u32_encodes_successfully() {
    let props = vec![StagedProperty::u32("val", vec![42u32; 500])];
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let mut codecs = Codecs::default();
    for prop in props {
        write_prop(&prop, &mut enc, &mut codecs).unwrap();
    }
    assert_ne!(enc.meta(), [] as [u8; 0]);
}

#[test]
fn similar_strings_grouped_into_shared_dict() {
    let vocab = &["Alice", "Bob", "Carol", "Dave"];
    let tile = tile_from_cols(&[("name:en", str_vals(vocab)), ("name:de", str_vals(vocab))]);

    let res = tile.analyze(true).unwrap();
    assert_eq!(
        res.properties[0].stats.shared_dict(),
        SharedDictRole::Owner("name:".to_string())
    );
    assert_eq!(
        res.properties[1].stats.shared_dict(),
        SharedDictRole::Member(0),
        "second similar string column should join the first column's SharedDict"
    );
}

#[test]
fn multiple_similar_string_columns_grouped() {
    let vocab = &["alpha", "beta", "gamma", "delta"];
    let tile = tile_from_cols(&[
        ("addr:zip", str_vals(vocab)),
        ("addr:street", str_vals(vocab)),
        ("addr:zipcode", str_vals(vocab)),
    ]);

    let res = tile.analyze(true).unwrap();
    assert_eq!(
        res.properties[0].stats.shared_dict(),
        SharedDictRole::Owner("addr:".to_string())
    );
    assert_eq!(
        res.properties[1].stats.shared_dict(),
        SharedDictRole::Member(0)
    );
    assert_eq!(
        res.properties[2].stats.shared_dict(),
        SharedDictRole::Member(0),
        "all similar string columns should join the first column's SharedDict"
    );
}

#[test]
fn dissimilar_strings_stay_scalar() {
    let tile = tile_from_cols(&[
        ("city:de", str_vals(&["Munich", "Manheim", "Garching"])),
        ("city:colourado", str_vals(&["Black", "Red", "Gold"])),
    ]);

    let res = tile.analyze(true).unwrap();

    assert_eq!(res.properties[0].stats.shared_dict(), SharedDictRole::None);
    assert_eq!(res.properties[1].stats.shared_dict(), SharedDictRole::None);
}

#[test]
fn mixed_scalars_and_grouped_strings() {
    let vocab = &["alpha", "beta", "gamma"];
    let tile = tile_from_cols(&[
        ("id", (1u32..=3).map(|v| PropValue::U32(Some(v))).collect()),
        ("name:en", str_vals(vocab)),
        ("name:de", str_vals(vocab)),
        (
            "count",
            [10i32, 20, 30]
                .iter()
                .map(|&v| PropValue::I32(Some(v)))
                .collect(),
        ),
    ]);

    let res = tile.analyze(true).unwrap();

    assert_eq!(res.properties[0].stats.shared_dict(), SharedDictRole::None);
    assert_eq!(
        res.properties[1].stats.shared_dict(),
        SharedDictRole::Owner("name:".to_string())
    );
    assert_eq!(
        res.properties[2].stats.shared_dict(),
        SharedDictRole::Member(1)
    );
    assert_eq!(res.properties[3].stats.shared_dict(), SharedDictRole::None);
}

#[test]
fn high_cardinality_digit_columns_not_grouped() {
    let n = 5000;
    let col_a: Vec<PropValue> = (0..n)
        .map(|i| PropValue::Str(Some(format!("way/{}", 100_000 + i).into())))
        .collect();
    let col_b: Vec<PropValue> = (0..n)
        .map(|i| PropValue::Str(Some(format!("{},{}", 200_000 + i, 300_000 + i).into())))
        .collect();
    let col_c: Vec<PropValue> = (0..n)
        .map(|i| {
            PropValue::Str(Some(
                format!("{}:{}|{}:{}", 200_000 + i, 4 + i, 300_000 + i, 8 + i).into(),
            ))
        })
        .collect();

    let tile = tile_from_cols(&[
        ("@id", col_a),
        ("relation_ids", col_b),
        ("relation_data", col_c),
    ]);
    let res = tile.analyze(true).unwrap();

    for (idx, prop) in res.properties.iter().enumerate() {
        assert_eq!(
            prop.stats.shared_dict(),
            SharedDictRole::None,
            "column {idx} should not be in a shared dict"
        );
    }
}

#[test]
fn overlapping_name_columns_stay_grouped() {
    let n = 500;
    let shared_names: Vec<String> = (0..n).map(|i| format!("Place_{i}")).collect();
    let col_name: Vec<PropValue> = shared_names
        .iter()
        .map(|s| PropValue::Str(Some(s.as_str().into())))
        .collect();
    let col_en: Vec<PropValue> = shared_names
        .iter()
        .enumerate()
        .map(|(i, s)| {
            if i % 10 == 0 {
                PropValue::Str(Some(format!("{s} (EN)").into()))
            } else {
                PropValue::Str(Some(s.as_str().into()))
            }
        })
        .collect();

    let tile = tile_from_cols(&[("name", col_name), ("name:en", col_en)]);
    let res = tile.analyze(true).unwrap();

    assert_eq!(
        res.properties[0].stats.shared_dict(),
        SharedDictRole::Owner("name".to_string())
    );
    assert_eq!(
        res.properties[1].stats.shared_dict(),
        SharedDictRole::Member(0)
    );
}

#[test]
fn encode_with_explicit_encoder_works() {
    let props = vec![StagedProperty::u32("id", (1_000u32..2_000).collect())];
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let mut codecs = Codecs::default();
    for prop in props {
        write_prop(&prop, &mut enc, &mut codecs).unwrap();
    }
    assert_ne!(enc.meta(), [] as [u8; 0]);
}
