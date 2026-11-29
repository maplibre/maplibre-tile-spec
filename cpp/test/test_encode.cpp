#include <gtest/gtest.h>

#include <mlt/decode/string.hpp>
#include <mlt/decoder.hpp>
#include <mlt/encoder.hpp>
#include <mlt/feature.hpp>
#include <mlt/geometry.hpp>
#include <mlt/layer.hpp>
#include <mlt/metadata/stream.hpp>
#include <mlt/metadata/tileset.hpp>
#include <mlt/properties.hpp>
#include <mlt/tile.hpp>
#include <mlt/util/buffer_stream.hpp>
#include <mlt/util/encoding/fsst.hpp>
#include <mlt/util/encoding/varint.hpp>
#include <mlt/util/encoding/zigzag.hpp>
#include <mlt/util/hilbert_curve.hpp>
#include <mlt/util/varint.hpp>
#include <mlt/util/zigzag.hpp>

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <ios>
#include <limits>
#include <map>
#include <numbers>
#include <optional>
#include <ostream>
#include <set>
#include <stdexcept>
#include <string>
#include <system_error>
#include <type_traits>
#include <utility>
#include <variant>
#include <vector>

using namespace mlt;

using GeometryType = metadata::tileset::GeometryType;
using HilbertCurve = mlt::util::HilbertCurve;

namespace std {
/// Allow optional IDs to be printed in test failure messages.
template <typename T>
// NOLINTNEXTLINE(misc-use-anonymous-namespace,bugprone-std-namespace-modification)
static std::ostream& operator<<(std::ostream& os, const std::optional<T>& opt) {
    if (opt.has_value()) {
        return os << *opt;
    }
    return os << "(none)";
}
} // namespace std

namespace {
TEST(EncodePrimitives, ZigZagRoundtrip) {
    for (const std::int32_t v : {0, 1, -1, 42, -42, 127, -128, 65535, -65536, 2147483647, -2147483647}) {
        auto encoded = util::encoding::encodeZigZag(v);
        auto decoded = util::decoding::decodeZigZag(encoded);
        EXPECT_EQ(v, decoded) << "Failed for value " << v;
    }
    for (const std::int64_t v : {0LL, 1LL, -1LL, 42LL, -42LL, 4294967296LL, -4294967296LL}) {
        auto encoded = util::encoding::encodeZigZag(v);
        auto decoded = util::decoding::decodeZigZag(encoded);
        EXPECT_EQ(v, decoded) << "Failed for value " << v;
    }
}

TEST(EncodePrimitives, VarintRoundtrip) {
    for (const std::uint32_t v : {0u, 1u, 127u, 128u, 16384u, 2097152u, 268435456u, 4294967295u}) {
        std::vector<std::uint8_t> buf;
        util::encoding::encodeVarint(v, buf);

        BufferStream stream({reinterpret_cast<const char*>(buf.data()), buf.size()});
        auto decoded = util::decoding::decodeVarint<std::uint32_t>(stream);
        EXPECT_EQ(v, decoded) << "Failed for value " << v;
        EXPECT_EQ(stream.getRemaining(), 0u);
    }
    for (const std::uint64_t v : {0ULL, 1ULL, 127ULL, 128ULL, 0xFFFFFFFFULL, 0xFFFFFFFFFFFFFFFFULL}) {
        std::vector<std::uint8_t> buf;
        util::encoding::encodeVarint(v, buf);

        BufferStream stream({reinterpret_cast<const char*>(buf.data()), buf.size()});
        auto decoded = util::decoding::decodeVarint<std::uint64_t>(stream);
        EXPECT_EQ(v, decoded) << "Failed for value " << v;
        EXPECT_EQ(stream.getRemaining(), 0u);
    }
}

TEST(EncodeMetadata, StreamMetadataRoundtrip) {
    using namespace metadata::stream;

    const StreamMetadata original(PhysicalStreamType::DATA,
                                  LogicalStreamType{DictionaryType::SINGLE},
                                  LogicalLevelTechnique::DELTA,
                                  LogicalLevelTechnique::NONE,
                                  PhysicalLevelTechnique::VARINT,
                                  42,
                                  100);

    auto encoded = original.encode();
    BufferStream stream({reinterpret_cast<const char*>(encoded.data()), encoded.size()});
    auto decoded = StreamMetadata::decode(stream);

    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getPhysicalStreamType(), PhysicalStreamType::DATA);
    EXPECT_EQ(decoded->getLogicalLevelTechnique1(), LogicalLevelTechnique::DELTA);
    EXPECT_EQ(decoded->getLogicalLevelTechnique2(), LogicalLevelTechnique::NONE);
    EXPECT_EQ(decoded->getPhysicalLevelTechnique(), PhysicalLevelTechnique::VARINT);
    EXPECT_EQ(decoded->getNumValues(), 42u);
    EXPECT_EQ(decoded->getByteLength(), 100u);
}

TEST(EncodeMetadata, RleStreamMetadataRoundtrip) {
    using namespace metadata::stream;

    const RleEncodedStreamMetadata original(PhysicalStreamType::DATA,
                                            std::nullopt,
                                            LogicalLevelTechnique::RLE,
                                            LogicalLevelTechnique::NONE,
                                            PhysicalLevelTechnique::VARINT,
                                            10,
                                            50,
                                            3,
                                            100);

    auto encoded = original.encode();
    BufferStream stream({reinterpret_cast<const char*>(encoded.data()), encoded.size()});
    auto decoded = StreamMetadata::decode(stream);

    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getMetadataType(), LogicalLevelTechnique::RLE);
    auto* rle = dynamic_cast<RleEncodedStreamMetadata*>(decoded.get());
    ASSERT_TRUE(rle);
    EXPECT_EQ(rle->getRuns(), 3u);
    EXPECT_EQ(rle->getNumRleValues(), 100u);
}

TEST(EncodeMetadata, FeatureTableRoundtrip) {
    using namespace metadata::tileset;

    FeatureTable table;
    table.name = "test_layer";
    table.extent = 4096;

    Column idCol;
    idCol.nullable = false;
    idCol.columnScope = ColumnScope::FEATURE;
    idCol.type = ScalarColumn{.type = LogicalScalarType::ID, .hasLongID = false};
    table.columns.push_back(std::move(idCol));

    Column geomCol;
    geomCol.nullable = false;
    geomCol.columnScope = ColumnScope::FEATURE;
    geomCol.type = ComplexColumn{.type = ComplexType::GEOMETRY};
    table.columns.push_back(std::move(geomCol));

    Column intCol;
    intCol.name = "population";
    intCol.nullable = true;
    intCol.columnScope = ColumnScope::FEATURE;
    intCol.type = ScalarColumn{.type = ScalarType::INT_32};
    table.columns.push_back(std::move(intCol));

    Column strCol;
    strCol.name = "name";
    strCol.nullable = true;
    strCol.columnScope = ColumnScope::FEATURE;
    strCol.type = ScalarColumn{.type = ScalarType::STRING};
    table.columns.push_back(std::move(strCol));

    auto encoded = encodeFeatureTable(table);
    BufferStream stream({reinterpret_cast<const char*>(encoded.data()), encoded.size()});
    auto decoded = decodeFeatureTable(stream);

    EXPECT_EQ(decoded.name, "test_layer");
    EXPECT_EQ(decoded.extent, 4096u);
    ASSERT_EQ(decoded.columns.size(), 4u);

    EXPECT_TRUE(decoded.columns[0].isID());
    EXPECT_TRUE(decoded.columns[1].isGeometry());
    EXPECT_EQ(decoded.columns[2].name, "population");
    EXPECT_TRUE(decoded.columns[2].nullable);
    EXPECT_EQ(decoded.columns[2].getScalarType().getPhysicalType(), ScalarType::INT_32);
    EXPECT_EQ(decoded.columns[3].name, "name");
    EXPECT_TRUE(decoded.columns[3].nullable);
    EXPECT_EQ(decoded.columns[3].getScalarType().getPhysicalType(), ScalarType::STRING);
}

// --- Helpers ---

MapLibreTile encodeDecode(const std::vector<Encoder::Layer>& layers, EncoderConfig config = {}) {
    const Encoder encoder;
    auto bytes = encoder.encode(layers, config);
    EXPECT_FALSE(bytes.empty());
    return Decoder().decode({reinterpret_cast<const char*>(bytes.data()), bytes.size()});
}

Encoder::Feature makePointFeature(std::uint64_t id,
                                  Encoder::Vertex v,
                                  std::map<std::string, Encoder::PropertyValue> props = {}) {
    Encoder::Feature f;
    f.id = id;
    f.geometry.type = metadata::tileset::GeometryType::POINT;
    f.geometry.coordinates = {v};
    f.properties = std::move(props);
    return f;
}

Encoder::Layer makeLayer(std::string name, std::vector<Encoder::Feature> features, std::uint32_t extent = 4096) {
    Encoder::Layer layer;
    layer.name = std::move(name);
    layer.extent = extent;
    layer.features = std::move(features);
    return layer;
}

/// The metadata of the vertex data stream in a tile holding one layer with only a geometry column
std::unique_ptr<metadata::stream::StreamMetadata> decodeVertexStreamMetadata(const std::vector<std::uint8_t>& bytes) {
    using namespace metadata::stream;
    BufferStream stream({reinterpret_cast<const char*>(bytes.data()), bytes.size()});
    util::decoding::decodeVarint<std::uint32_t>(stream); // layer length
    util::decoding::decodeVarint<std::uint32_t>(stream); // layer tag
    metadata::tileset::decodeFeatureTable(stream);
    const auto numStreams = util::decoding::decodeVarint<std::uint32_t>(stream);
    for (std::uint32_t i = 0; i < numStreams; ++i) {
        auto streamMetadata = StreamMetadata::decode(stream);
        if (streamMetadata->getPhysicalStreamType() == PhysicalStreamType::DATA) {
            return streamMetadata;
        }
        stream.consume(streamMetadata->getByteLength());
    }
    return nullptr;
}

template <typename T>
T unwrapProperty(const Property& prop) {
    return std::visit(
        [](const auto& v) -> T {
            using V = std::decay_t<decltype(v)>;
            if constexpr (std::is_same_v<V, T>) {
                return v;
            } else if constexpr (std::is_same_v<V, std::optional<T>>) {
                return v.value();
            } else {
                throw std::bad_variant_access();
            }
        },
        prop);
}

// --- Encode roundtrip tests ---

TEST(Encode, MultipleFeatures) {
    std::vector<Encoder::Feature> features;
    features.reserve(100);
    for (int i = 0; i < 100; ++i) {
        features.push_back(makePointFeature(i,
                                            {.x = i * 10, .y = i * 20},
                                            {
                                                {"rank", std::int32_t{i}},
                                                {"name", std::string("POI #" + std::to_string(i))},
                                            }));
    }
    auto layer = makeLayer("pois", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("pois");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures().size(), 100u);

    std::set<Feature::id_t> decodedIds;
    for (const auto& f : decoded->getFeatures()) {
        if (const auto id = f.getID(); id) {
            decodedIds.insert(*id);
        }
    }
    for (int i = 0; i < 100; ++i) {
        EXPECT_TRUE(decodedIds.count(i)) << "missing feature id " << i;
    }
}

TEST(Encode, NullableIntProperty) {
    auto layer = makeLayer("test",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"pop", std::int32_t{100}}}),
                               makePointFeature(2, {.x = 30, .y = 40}),
                               makePointFeature(3, {.x = 50, .y = 60}, {{"pop", std::int32_t{200}}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("test");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 3u);

    const auto& popProp = decoded->getProperties().at("pop");
    auto v0 = popProp.getProperty(0);
    auto v1 = popProp.getProperty(1);
    auto v2 = popProp.getProperty(2);
    ASSERT_TRUE(v0.has_value());
    EXPECT_EQ(std::get<std::int32_t>(*v0), 100);
    EXPECT_FALSE(v1.has_value());
    ASSERT_TRUE(v2.has_value());
    EXPECT_EQ(std::get<std::int32_t>(*v2), 200);
}

TEST(Encode, PropertyValueTypes) {
    auto layer = makeLayer("types",
                           {
                               makePointFeature(1,
                                                {.x = 100, .y = 200},
                                                {
                                                    {"bool_val", true},
                                                    {"int32_val", std::int32_t{-42}},
                                                    {"int64_val", std::int64_t{9999999999LL}},
                                                    {"float_val", 1.5f},
                                                    {"string_val", std::string("hello world")},
                                                }),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("types");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 1u);

    const auto& props = decoded->getProperties();
    EXPECT_EQ(props.at("int32_val").getType(), metadata::tileset::ScalarType::INT_32);
    EXPECT_EQ(std::get<std::int32_t>(*props.at("int32_val").getProperty(0)), -42);
    EXPECT_EQ(props.at("bool_val").getType(), metadata::tileset::ScalarType::BOOLEAN);
    EXPECT_EQ(std::get<bool>(*props.at("bool_val").getProperty(0)), true);
    EXPECT_EQ(props.at("int64_val").getType(), metadata::tileset::ScalarType::INT_64);
    EXPECT_FLOAT_EQ(std::get<float>(*props.at("float_val").getProperty(0)), 1.5f);
    EXPECT_EQ(props.at("string_val").getType(), metadata::tileset::ScalarType::STRING);
    EXPECT_EQ(std::get<std::string_view>(*props.at("string_val").getProperty(0)), "hello world");
}

TEST(Encode, AllPropertyTypes) {
    std::vector<Encoder::Feature> features;
    features.reserve(10);
    for (int i = 0; i < 10; ++i) {
        features.push_back(makePointFeature(i,
                                            {.x = i * 100, .y = i * 100},
                                            {
                                                {"bool_val", (i % 2 == 0)},
                                                {"int32_val", static_cast<std::int32_t>(-100 + (i * 20))},
                                                {"int64_val", static_cast<std::int64_t>(-9999999999LL + i)},
                                                {"uint32_val", static_cast<std::uint32_t>(3000000000u + i)},
                                                {"uint64_val", static_cast<std::uint64_t>(18000000000000000000ULL + i)},
                                                {"float_val", static_cast<float>(i) * 0.5f},
                                                {"double_val", static_cast<double>(i) * 0.5},
                                                {"string_val", std::string("str_") + std::to_string(i)},
                                            }));
    }
    auto layer = makeLayer("all_types", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("all_types");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 10u);

    const auto& props = decoded->getProperties();
    for (int i = 0; i < 10; ++i) {
        EXPECT_EQ(unwrapProperty<bool>(*props.at("bool_val").getProperty(i)), (i % 2 == 0));
        EXPECT_EQ(unwrapProperty<std::int32_t>(*props.at("int32_val").getProperty(i)), -100 + (i * 20));
        EXPECT_EQ(unwrapProperty<std::int64_t>(*props.at("int64_val").getProperty(i)), -9999999999LL + i);
        EXPECT_EQ(unwrapProperty<std::uint32_t>(*props.at("uint32_val").getProperty(i)), 3000000000u + i);
        EXPECT_EQ(unwrapProperty<std::uint64_t>(*props.at("uint64_val").getProperty(i)), 18000000000000000000ULL + i);
        EXPECT_FLOAT_EQ(unwrapProperty<float>(*props.at("float_val").getProperty(i)), float(i) * 0.5f);
        EXPECT_DOUBLE_EQ(unwrapProperty<double>(*props.at("double_val").getProperty(i)), double(i) * 0.5);
        EXPECT_EQ(std::get<std::string_view>(*props.at("string_val").getProperty(i)),
                  std::string("str_") + std::to_string(i));
    }
}

TEST(Encode, NullableAllTypes) {
    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 6; ++i) {
        std::map<std::string, Encoder::PropertyValue> props;
        if (i % 2 == 0) {
            props = {
                {"int32_val", static_cast<std::int32_t>(i)},
                {"int64_val", static_cast<std::int64_t>(i)},
                {"uint32_val", static_cast<std::uint32_t>(i)},
                {"uint64_val", static_cast<std::uint64_t>(i)},
                {"float_val", static_cast<float>(i)},
                {"double_val", static_cast<double>(i)},
                {"bool_val", true},
            };
        }
        features.push_back(makePointFeature(i, {.x = i * 100, .y = i * 100}, std::move(props)));
    }
    auto layer = makeLayer("nullable", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("nullable");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 6u);

    for (const auto& [name, pp] : decoded->getProperties()) {
        for (int i = 0; i < 6; ++i) {
            const auto val = pp.getProperty(i);
            if (i % 2 == 0) {
                EXPECT_TRUE(val.has_value()) << name << " at " << i << " should be present";
            } else {
                EXPECT_FALSE(val.has_value()) << name << " at " << i << " should be null";
            }
        }
    }
}

TEST(Encode, EmptyLayer) {
    auto tile = encodeDecode({
        makeLayer("empty", {}),
        makeLayer("nonempty", {makePointFeature(1, {.x = 50, .y = 50})}),
    });
    EXPECT_FALSE(tile.getLayer("empty"));
    EXPECT_TRUE(tile.getLayer("nonempty"));
}

TEST(Encode, SingleVertexLineString) {
    Encoder::Layer layer;
    layer.name = "degenerate";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
    f.geometry.coordinates = {{.x = 100, .y = 200}};
    layer.features.push_back(std::move(f));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("degenerate");
    ASSERT_TRUE(decoded);
    const auto& ls = dynamic_cast<const geometry::LineString&>(decoded->getFeatures()[0].getGeometry());
    EXPECT_EQ(ls.getCoordinates().size(), 1u);
}

TEST(Encode, BoundaryCoordinates) {
    std::vector<std::pair<std::int32_t, std::int32_t>> coords = {
        {0, 0},
        {4096, 4096},
        {-4096, -4096},
        {4096, 0},
        {0, 4096},
    };

    std::vector<Encoder::Feature> features;
    features.reserve(coords.size());
    for (std::size_t i = 0; i < coords.size(); ++i) {
        features.push_back(makePointFeature(i, {.x = coords[i].first, .y = coords[i].second}));
    }
    auto layer = makeLayer("boundary", std::move(features));

    EncoderConfig config;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);
    const auto* decoded = tile.getLayer("boundary");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), coords.size());

    for (std::size_t i = 0; i < coords.size(); ++i) {
        const auto& pt = dynamic_cast<const geometry::Point&>(decoded->getFeatures()[i].getGeometry());
        EXPECT_FLOAT_EQ(pt.getCoordinate().x, static_cast<float>(coords[i].first));
        EXPECT_FLOAT_EQ(pt.getCoordinate().y, static_cast<float>(coords[i].second));
    }
}

TEST(Encode, MaxUint64Id) {
    std::vector<std::uint64_t> testIds = {
        0,
        1,
        std::numeric_limits<std::uint32_t>::max(),
        static_cast<std::uint64_t>(std::numeric_limits<std::uint32_t>::max()) + 1,
        std::numeric_limits<std::uint64_t>::max() / 2,
    };

    std::vector<Encoder::Feature> features;
    features.reserve(testIds.size());
    for (auto id : testIds) {
        features.push_back(makePointFeature(id, {.x = 50, .y = 50}));
    }
    auto layer = makeLayer("big_ids", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("big_ids");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), testIds.size());

    for (std::size_t i = 0; i < testIds.size(); ++i) {
        EXPECT_EQ(decoded->getFeatures()[i].getID(), testIds[i]);
    }
}

TEST(Encode, Uint64IdAcrossSignedBoundary) {
    const auto kInt64Max = static_cast<std::uint64_t>(std::numeric_limits<std::int64_t>::max());
    const std::vector<std::uint64_t> testIds = {
        kInt64Max - 1,
        kInt64Max,
        kInt64Max + 1,
        std::numeric_limits<std::uint64_t>::max(),
    };

    std::vector<Encoder::Feature> features;
    features.reserve(testIds.size());
    for (auto id : testIds) {
        features.push_back(makePointFeature(id, {.x = 10, .y = 10}));
    }

    EncoderConfig config;
    config.sortFeatures = false;

    auto tile = encodeDecode({makeLayer("u64_boundary", std::move(features))}, config);
    const auto* decoded = tile.getLayer("u64_boundary");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), testIds.size());

    for (std::size_t i = 0; i < testIds.size(); ++i) {
        EXPECT_EQ(decoded->getFeatures()[i].getID(), testIds[i]) << "ID mismatch at index " << i;
    }
}

TEST(Encode, Uint64IdAcrossSignedBoundaryForcedDelta) {
    const auto kInt64Max = static_cast<std::uint64_t>(std::numeric_limits<std::int64_t>::max());
    const std::vector<std::uint64_t> testIds = {
        kInt64Max,
        kInt64Max + 1,
        kInt64Max,
        kInt64Max + 1,
        kInt64Max + 2,
        kInt64Max - 1,
    };

    std::vector<Encoder::Feature> features;
    features.reserve(testIds.size());
    for (std::size_t i = 0; i < testIds.size(); ++i) {
        features.push_back(makePointFeature(testIds[i], {.x = static_cast<std::int32_t>(i), .y = 0}));
    }

    EncoderConfig config;
    config.sortFeatures = false;
    config.integerEncodingOption = IntegerEncodingOption::DELTA;

    auto tile = encodeDecode({makeLayer("u64_boundary_delta", std::move(features))}, config);
    const auto* decoded = tile.getLayer("u64_boundary_delta");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), testIds.size());

    for (std::size_t i = 0; i < testIds.size(); ++i) {
        EXPECT_EQ(decoded->getFeatures()[i].getID(), testIds[i]) << "ID mismatch at index " << i;
    }
}

TEST(Encode, Uint64PropertyAcrossSignedBoundaryForcedDelta) {
    const auto kInt64Max = static_cast<std::uint64_t>(std::numeric_limits<std::int64_t>::max());
    const std::vector<std::uint64_t> values = {
        kInt64Max,
        kInt64Max + 1,
        kInt64Max,
        kInt64Max + 2,
    };

    std::vector<Encoder::Feature> features;
    features.reserve(values.size());
    for (std::size_t i = 0; i < values.size(); ++i) {
        const auto featureId = static_cast<std::uint64_t>(i) + 1ULL;
        features.push_back(
            makePointFeature(featureId, {.x = static_cast<std::int32_t>(i), .y = 0}, {{"u64_boundary", values[i]}}));
    }

    EncoderConfig config;
    config.sortFeatures = false;
    config.integerEncodingOption = IntegerEncodingOption::DELTA;

    auto tile = encodeDecode({makeLayer("u64_prop_boundary_delta", std::move(features))}, config);
    const auto* decoded = tile.getLayer("u64_prop_boundary_delta");
    ASSERT_TRUE(decoded);

    const auto& prop = decoded->getProperties().at("u64_boundary");
    ASSERT_EQ(decoded->getFeatures().size(), values.size());
    for (std::size_t i = 0; i < values.size(); ++i) {
        EXPECT_EQ(unwrapProperty<std::uint64_t>(*prop.getProperty(static_cast<std::uint32_t>(i))), values[i])
            << "Property mismatch at index " << i;
    }
}

TEST(Encode, LongStrings) {
    std::vector<Encoder::Feature> features;
    features.reserve(10);
    for (int i = 0; i < 10; ++i) {
        features.push_back(
            makePointFeature(i,
                             {.x = i, .y = i},
                             {
                                 {"long_str", std::string(10000 + (i * 1000), 'a' + (i % 26))},
                                 {"unicode_str", std::string("Ünïcödé_τεστ_") + std::to_string(i) + "_日本語"},
                             }));
    }
    auto layer = makeLayer("strings", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("strings");
    ASSERT_TRUE(decoded);

    const auto& longProp = decoded->getProperties().at("long_str");
    for (int i = 0; i < 10; ++i) {
        auto sv = std::get<std::string_view>(*longProp.getProperty(i));
        EXPECT_EQ(sv.size(), 10000u + (i * 1000u));
        EXPECT_EQ(sv[0], 'a' + (i % 26));
    }

    const auto& uniProp = decoded->getProperties().at("unicode_str");
    for (int i = 0; i < 10; ++i) {
        auto expected = std::string("Ünïcödé_τεστ_") + std::to_string(i) + "_日本語";
        EXPECT_EQ(std::get<std::string_view>(*uniProp.getProperty(i)), expected);
    }
}

TEST(Encode, ByteOrderMarkIsPartOfTheStringValue) {
    const std::string bom = "\xEF\xBB\xBF";
    std::vector<Encoder::Feature> features;
    features.reserve(4);
    for (int i = 0; i < 4; ++i) {
        features.push_back(makePointFeature(i,
                                            {.x = i, .y = i},
                                            {
                                                {"leading", bom + "value" + std::to_string(i)},
                                                {"middle", "val" + bom + "ue" + std::to_string(i)},
                                                {"only", bom},
                                                {"repeated", bom + "shared"},
                                            }));
    }
    auto layer = makeLayer("bom", std::move(features));

    for (const bool useFsst : {false, true}) {
        EncoderConfig config;
        config.sortFeatures = false;
        config.useFsst = useFsst;
        auto tile = encodeDecode({layer}, config);
        const auto* decoded = tile.getLayer("bom");
        ASSERT_TRUE(decoded);
        const auto& props = decoded->getProperties();
        for (int i = 0; i < 4; ++i) {
            EXPECT_EQ(std::get<std::string_view>(*props.at("leading").getProperty(i)),
                      bom + "value" + std::to_string(i));
            EXPECT_EQ(std::get<std::string_view>(*props.at("middle").getProperty(i)),
                      "val" + bom + "ue" + std::to_string(i));
            EXPECT_EQ(std::get<std::string_view>(*props.at("only").getProperty(i)), bom);
            EXPECT_EQ(std::get<std::string_view>(*props.at("repeated").getProperty(i)), bom + "shared");
        }
    }
}

TEST(Encode, DegeneratePolygon) {
    Encoder::Layer layer;
    layer.name = "degenerate_poly";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::POLYGON;
    f.geometry.coordinates = {{.x = 0, .y = 0}, {.x = 100, .y = 0}, {.x = 100, .y = 100}};
    f.geometry.ringSizes = {3};
    layer.features.push_back(std::move(f));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("degenerate_poly");
    ASSERT_TRUE(decoded);
    const auto& poly = dynamic_cast<const geometry::Polygon&>(decoded->getFeatures()[0].getGeometry());
    ASSERT_EQ(poly.getRings().size(), 1u);
    EXPECT_GE(poly.getRings()[0].size(), 3u);
}

TEST(Encode, ManyFeatures) {
    constexpr int N = 10000;
    std::vector<Encoder::Feature> features;
    features.reserve(N);
    for (int i = 0; i < N; ++i) {
        features.push_back(makePointFeature(i,
                                            {.x = i % 4096, .y = i / 4096},
                                            {
                                                {"idx", std::int32_t{i}},
                                            }));
    }
    auto layer = makeLayer("many", std::move(features));

    EncoderConfig config;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);
    const auto* decoded = tile.getLayer("many");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), N);

    const auto& idxProp = decoded->getProperties().at("idx");
    for (int i = 0; i < N; ++i) {
        EXPECT_EQ(unwrapProperty<std::int32_t>(*idxProp.getProperty(i)), i);
    }
}

TEST(Encode, MultiPolygonManyParts) {
    Encoder::Layer layer;
    layer.name = "multi_many";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::MULTIPOLYGON;
    for (int p = 0; p < 20; ++p) {
        const int ox = (p % 5) * 800;
        const int oy = (p / 5) * 800;
        f.geometry.parts.push_back(
            {{.x = ox, .y = oy}, {.x = ox + 100, .y = oy}, {.x = ox + 100, .y = oy + 100}, {.x = ox, .y = oy + 100}});
        f.geometry.partRingSizes.push_back({4});
    }
    layer.features.push_back(std::move(f));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("multi_many");
    ASSERT_TRUE(decoded);
    const auto& mp = dynamic_cast<const geometry::MultiPolygon&>(decoded->getFeatures()[0].getGeometry());
    EXPECT_EQ(mp.getPolygons().size(), 20u);
}

TEST(Encode, LargeIntegerEncoding) {
    std::vector<Encoder::Feature> features;
    features.reserve(50);
    for (int i = 0; i < 50; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"seq", std::int32_t{i * 100}}}));
    }
    for (int i = 50; i < 100; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"seq", std::int32_t{999}}}));
    }
    auto layer = makeLayer("test", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("test");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 100u);

    const auto& seqProp = decoded->getProperties().at("seq");
    for (int i = 0; i < 50; ++i) {
        EXPECT_EQ(std::get<std::int32_t>(*seqProp.getProperty(i)), i * 100);
    }
    for (int i = 50; i < 100; ++i) {
        EXPECT_EQ(std::get<std::int32_t>(*seqProp.getProperty(i)), 999);
    }
}

// With a fixed integer encoding option (PLAIN, or DELTA, which unsigned streams store as plain), the
// encoder builds only the requested encoding instead of all candidates. The decoded tile must not change.
TEST(Encode, FixedIntegerEncodingOptionsRoundtrip) {
    std::vector<Encoder::Vertex> line;
    line.reserve(200);
    for (int i = 0; i < 200; ++i) {
        // steps of equal size with occasional jumps, so delta and RLE candidates would differ
        line.push_back({.x = (i % 10 == 0) ? i * 7 : i * 3, .y = 4000 - (i * 5)});
    }

    std::vector<Encoder::Feature> features;
    features.reserve(60);
    for (int i = 0; i < 60; ++i) {
        Encoder::Feature f;
        f.id = 1000 + i;
        f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
        f.geometry.coordinates = line;
        f.properties["rank"] = std::int32_t{i < 30 ? 5 : i}; // a run, then a sequence
        f.properties["count"] = static_cast<std::uint32_t>(i * 1000);
        f.properties["big"] = std::int64_t{1} << (20 + (i % 30));
        // Above INT32_MAX, so the column can't take the signed path and uses the unsigned encoding
        f.properties["huge"] = static_cast<std::uint32_t>(3'000'000'000U + static_cast<std::uint32_t>(i));
        features.push_back(std::move(f));
    }
    const auto layer = makeLayer("fixed", std::move(features));

    for (const auto option : {IntegerEncodingOption::PLAIN, IntegerEncodingOption::DELTA}) {
        EncoderConfig config;
        config.sortFeatures = false;
        config.enableMortonEncoding = false;
        config.integerEncodingOption = option;
        config.geometryEncodingOption = option;

        auto tile = encodeDecode({layer}, config);
        const auto* decoded = tile.getLayer("fixed");
        ASSERT_TRUE(decoded);
        ASSERT_EQ(decoded->getFeatures().size(), 60u);

        const auto& rank = decoded->getProperties().at("rank");
        const auto& count = decoded->getProperties().at("count");
        const auto& big = decoded->getProperties().at("big");
        const auto& huge = decoded->getProperties().at("huge");
        for (int i = 0; i < 60; ++i) {
            const auto& feature = decoded->getFeatures()[i];
            EXPECT_EQ(feature.getID(), static_cast<std::uint64_t>(1000 + i));

            const auto& ls = dynamic_cast<const geometry::LineString&>(feature.getGeometry());
            ASSERT_EQ(ls.getCoordinates().size(), line.size());
            for (std::size_t v = 0; v < line.size(); ++v) {
                EXPECT_EQ(ls.getCoordinates()[v].x, static_cast<float>(line[v].x));
                EXPECT_EQ(ls.getCoordinates()[v].y, static_cast<float>(line[v].y));
            }

            EXPECT_EQ(std::get<std::int32_t>(*rank.getProperty(i)), i < 30 ? 5 : i);
            EXPECT_EQ(std::get<std::uint32_t>(*count.getProperty(i)), static_cast<std::uint32_t>(i * 1000));
            EXPECT_EQ(std::get<std::int64_t>(*big.getProperty(i)), std::int64_t{1} << (20 + (i % 30)));
            EXPECT_EQ(std::get<std::uint32_t>(*huge.getProperty(i)), 3'000'000'000U + static_cast<std::uint32_t>(i));
        }
    }
}

TEST(Encode, LongIdRoundtrip) {
    auto layer = makeLayer("longids", {makePointFeature(0xFFFFFFFF00000001ULL, {.x = 10, .y = 20})});

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("longids");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures()[0].getID(), 0xFFFFFFFF00000001ULL);
}

TEST(Encode, MultiPointRoundtrip) {
    Encoder::Layer layer;
    layer.name = "layer";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::MULTIPOINT;
    f.geometry.coordinates = {{.x = 100, .y = 200}, {.x = 300, .y = 400}};
    f.properties["key"] = true;
    layer.features.push_back(std::move(f));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("layer");
    ASSERT_TRUE(decoded);

    const auto& mp = dynamic_cast<const geometry::MultiPoint&>(decoded->getFeatures()[0].getGeometry());
    ASSERT_EQ(mp.getCoordinates().size(), 2u);
    EXPECT_EQ(mp.getCoordinates()[0].x, 100.0f);
    EXPECT_EQ(mp.getCoordinates()[0].y, 200.0f);
    EXPECT_EQ(mp.getCoordinates()[1].x, 300.0f);
    EXPECT_EQ(mp.getCoordinates()[1].y, 400.0f);
}

TEST(Encode, MultiLineStringRoundtrip) {
    Encoder::Layer layer;
    layer.name = "layer";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::MULTILINESTRING;
    f.geometry.parts = {
        {{.x = 0, .y = 0}, {.x = 100, .y = 100}, {.x = 200, .y = 50}},
        {{.x = 300, .y = 300}, {.x = 400, .y = 200}},
    };
    f.properties["key"] = true;
    layer.features.push_back(std::move(f));

    auto tile = encodeDecode({layer});
    const auto& mls = dynamic_cast<const geometry::MultiLineString&>(
        tile.getLayer("layer")->getFeatures()[0].getGeometry());
    ASSERT_EQ(mls.getLineStrings().size(), 2u);
    EXPECT_EQ(mls.getLineStrings()[0].size(), 3u);
    EXPECT_EQ(mls.getLineStrings()[1].size(), 2u);
}

TEST(Encode, PolygonWithHoleRoundtrip) {
    Encoder::Layer layer;
    layer.name = "layer";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::POLYGON;
    f.geometry.coordinates = {
        {.x = 0, .y = 0},
        {.x = 1000, .y = 0},
        {.x = 1000, .y = 1000},
        {.x = 0, .y = 1000},
        {.x = 200, .y = 200},
        {.x = 800, .y = 200},
        {.x = 800, .y = 800},
        {.x = 200, .y = 800},
    };
    f.geometry.ringSizes = {4, 4};
    layer.features.push_back(std::move(f));

    auto tile = encodeDecode({layer});
    const auto& poly = dynamic_cast<const geometry::Polygon&>(tile.getLayer("layer")->getFeatures()[0].getGeometry());
    ASSERT_EQ(poly.getRings().size(), 2u);
    EXPECT_EQ(poly.getRings()[0].size(), 5u);
    EXPECT_EQ(poly.getRings()[1].size(), 5u);
}

TEST(Encode, MultipleLayers) {
    Encoder::Layer lines;
    lines.name = "lines";
    lines.extent = 4096;
    Encoder::Feature lf;
    lf.id = 2;
    lf.geometry.type = metadata::tileset::GeometryType::LINESTRING;
    lf.geometry.coordinates = {{.x = 0, .y = 0}, {.x = 100, .y = 100}};
    lines.features.push_back(std::move(lf));

    auto tile = encodeDecode({
        makeLayer("points", {makePointFeature(1, {.x = 50, .y = 50})}),
        lines,
    });
    EXPECT_EQ(tile.getLayer("points")->getFeatures().size(), 1u);
    EXPECT_EQ(tile.getLayer("lines")->getFeatures().size(), 1u);
}

// --- FSST ---

TEST(FSST, EncodeDecodeRoundtrip) {
    std::string input = "AAAAAAABBBAAACCdddddEEEEEEfffEEEEAAAAAddddCC";
    std::vector<std::uint8_t> data(input.begin(), input.end());

    auto result = mlt::util::encoding::fsst::encode(data);

    EXPECT_FALSE(result.symbols.empty());
    EXPECT_LT(result.compressedData.size(), data.size());

    auto decoded = mlt::decoder::StringDecoder::decodeFSST(
        result.symbols, result.symbolLengths, result.compressedData, data.size());
    EXPECT_EQ(decoded.size(), data.size());
    EXPECT_EQ(0, std::memcmp(data.data(), decoded.data(), data.size()));
}

TEST(FSST, EncodeDecodeRealisticStrings) {
    std::vector<std::string> strings;
    for (int i = 0; i < 100; ++i) {
        for (const auto& s : {"residential",
                              "secondary",
                              "tertiary",
                              "primary",
                              "unclassified",
                              "service",
                              "footway",
                              "track",
                              "path",
                              "cycleway"}) {
            strings.emplace_back(s);
        }
    }

    std::vector<std::uint8_t> joined;
    for (const auto& s : strings) {
        joined.insert(joined.end(), s.begin(), s.end());
    }

    auto result = mlt::util::encoding::fsst::encode(joined);
    EXPECT_LT(result.compressedData.size(), joined.size());

    auto decoded = mlt::decoder::StringDecoder::decodeFSST(
        result.symbols, result.symbolLengths, result.compressedData, joined.size());
    EXPECT_EQ(decoded.size(), joined.size());
    EXPECT_EQ(0, memcmp(joined.data(), decoded.data(), joined.size()));
}

TEST(Encode, FsstStringRoundtrip) {
    std::vector<std::string> roadTypes = {"residential",
                                          "secondary",
                                          "tertiary",
                                          "primary",
                                          "unclassified",
                                          "service",
                                          "footway",
                                          "track",
                                          "path",
                                          "cycleway"};

    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 200; ++i) {
        Encoder::Feature f;
        f.id = i;
        f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
        f.geometry.coordinates = {{.x = i * 10, .y = i * 10}, {.x = (i * 10) + 100, .y = (i * 10) + 100}};
        f.properties["highway"] = roadTypes[i % roadTypes.size()];
        f.properties["name"] = std::string("Road ") + std::to_string(i);
        features.push_back(std::move(f));
    }

    auto tile = encodeDecode({makeLayer("roads", std::move(features))});
    const auto* decoded = tile.getLayer("roads");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 200u);

    const auto& props = decoded->getProperties();
    for (int i = 0; i < 200; ++i) {
        EXPECT_EQ(std::get<std::string_view>(*props.at("highway").getProperty(i)), roadTypes[i % roadTypes.size()]);
        EXPECT_EQ(std::get<std::string_view>(*props.at("name").getProperty(i)),
                  std::string("Road ") + std::to_string(i));
    }
}

// --- Hilbert curve ---

TEST(HilbertCurve, JavaCrossValidation) {
    struct TestCase {
        std::uint32_t bits, x, y, expected;
    };
    const TestCase cases[] = {
        {.bits = 2, .x = 0, .y = 0, .expected = 0},
        {.bits = 2, .x = 1, .y = 0, .expected = 1},
        {.bits = 2, .x = 1, .y = 1, .expected = 2},
        {.bits = 2, .x = 0, .y = 1, .expected = 3},
        {.bits = 2, .x = 0, .y = 2, .expected = 4},
        {.bits = 2, .x = 0, .y = 3, .expected = 5},
        {.bits = 2, .x = 1, .y = 3, .expected = 6},
        {.bits = 2, .x = 1, .y = 2, .expected = 7},
        {.bits = 2, .x = 2, .y = 2, .expected = 8},
        {.bits = 2, .x = 2, .y = 3, .expected = 9},
        {.bits = 2, .x = 3, .y = 3, .expected = 10},
        {.bits = 2, .x = 3, .y = 2, .expected = 11},
        {.bits = 2, .x = 3, .y = 1, .expected = 12},
        {.bits = 2, .x = 2, .y = 1, .expected = 13},
        {.bits = 2, .x = 2, .y = 0, .expected = 14},
        {.bits = 2, .x = 3, .y = 0, .expected = 15},
        {.bits = 3, .x = 0, .y = 0, .expected = 0},
        {.bits = 3, .x = 7, .y = 7, .expected = 42},
        {.bits = 3, .x = 4, .y = 4, .expected = 32},
        {.bits = 3, .x = 3, .y = 3, .expected = 10},
        {.bits = 3, .x = 1, .y = 6, .expected = 23},
        {.bits = 3, .x = 5, .y = 2, .expected = 55},
        {.bits = 5, .x = 0, .y = 0, .expected = 0},
        {.bits = 5, .x = 31, .y = 31, .expected = 682},
        {.bits = 5, .x = 16, .y = 16, .expected = 512},
        {.bits = 5, .x = 3, .y = 4, .expected = 31},
        {.bits = 5, .x = 10, .y = 20, .expected = 476},
        {.bits = 5, .x = 25, .y = 7, .expected = 982},
        {.bits = 13, .x = 0, .y = 0, .expected = 0},
        {.bits = 13, .x = 4095, .y = 4095, .expected = 11184810},
        {.bits = 13, .x = 2048, .y = 2048, .expected = 8388608},
        {.bits = 13, .x = 100, .y = 200, .expected = 52442},
        {.bits = 13, .x = 3000, .y = 1000, .expected = 4889386},
        {.bits = 13, .x = 500, .y = 4000, .expected = 16519952},
        {.bits = 14, .x = 0, .y = 0, .expected = 0},
        {.bits = 14, .x = 8191, .y = 8191, .expected = 44739242},
        {.bits = 14, .x = 4096, .y = 4096, .expected = 33554432},
        {.bits = 14, .x = 1000, .y = 2000, .expected = 3147584},
    };

    for (const auto& tc : cases) {
        EXPECT_EQ(HilbertCurve::xy2d(tc.bits, tc.x, tc.y), tc.expected)
            << "bits=" << tc.bits << " x=" << tc.x << " y=" << tc.y;
    }
}

TEST(HilbertCurve, RoundtripThroughSpaceFillingCurve) {
    const HilbertCurve curve(0, 4095);

    for (int x = 0; x < 4096; x += 512) {
        for (int y = 0; y < 4096; y += 512) {
            auto d = curve.encode({static_cast<float>(x), static_cast<float>(y)});
            auto pt = curve.decode(d);
            EXPECT_EQ(static_cast<int>(pt.x), x) << "x=" << x << " y=" << y;
            EXPECT_EQ(static_cast<int>(pt.y), y) << "x=" << x << " y=" << y;
        }
    }
}

// --- Vertex dictionary ---

TEST(Encode, VertexDictionaryRoundtrip) {
    std::vector<Encoder::Vertex> sharedVerts = {
        {.x = 100, .y = 200},
        {.x = 300, .y = 400},
        {.x = 500, .y = 600},
        {.x = 700, .y = 800},
        {.x = 900, .y = 1000},
        {.x = 1200, .y = 1400},
        {.x = 1600, .y = 1800},
        {.x = 2000, .y = 2200},
        {.x = 2500, .y = 2800},
        {.x = 3000, .y = 3200},
    };

    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 200; ++i) {
        Encoder::Feature f;
        f.id = i;
        f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
        f.geometry.coordinates = {
            sharedVerts[i % sharedVerts.size()],
            sharedVerts[(i + 1) % sharedVerts.size()],
            sharedVerts[(i + 2) % sharedVerts.size()],
        };
        features.push_back(std::move(f));
    }

    auto tile = encodeDecode({makeLayer("dense", std::move(features))});
    const auto* decoded = tile.getLayer("dense");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 200u);

    std::map<std::uint64_t, const mlt::Feature*> byId;
    for (const auto& f : decoded->getFeatures()) {
        if (const auto id = f.getID(); id) {
            byId[*id] = &f;
        }
    }

    for (int i = 0; i < 200; ++i) {
        const auto& ls = dynamic_cast<const geometry::LineString&>(byId.at(i)->getGeometry());
        ASSERT_EQ(ls.getCoordinates().size(), 3u);
        for (int j = 0; j < 3; ++j) {
            auto& expected = sharedVerts[(i + j) % sharedVerts.size()];
            EXPECT_EQ(static_cast<int>(ls.getCoordinates()[j].x), expected.x) << "feature " << i;
            EXPECT_EQ(static_cast<int>(ls.getCoordinates()[j].y), expected.y) << "feature " << i;
        }
    }
}

TEST(Encode, VertexStreamIsComponentwiseDelta) {
    // Evenly spaced points give a run of equal deltas, which RLE would shrink further.
    // Other decoders would read an RLE vertex stream as runs of coordinates, not of deltas.
    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 100; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}));
    }

    EncoderConfig config;
    config.includeIds = false;
    config.sortFeatures = false;
    const auto bytes = Encoder().encode({makeLayer("diagonal", std::move(features))}, config);

    const auto vertexStream = decodeVertexStreamMetadata(bytes);
    ASSERT_TRUE(vertexStream);
    EXPECT_EQ(vertexStream->getLogicalStreamType()->getDictionaryType(), metadata::stream::DictionaryType::VERTEX);
    EXPECT_EQ(vertexStream->getLogicalLevelTechnique1(), metadata::stream::LogicalLevelTechnique::COMPONENTWISE_DELTA);
    EXPECT_EQ(vertexStream->getLogicalLevelTechnique2(), metadata::stream::LogicalLevelTechnique::NONE);
}

TEST(Encode, RepeatedPolygonVerticesStayComponentwiseDelta) {
    // Repeated vertices outside the Hilbert/Morton range force a plain vertex stream where RLE on the
    // zigzag deltas would be much smaller, while default AUTO must still match explicit PLAIN encoding.
    std::vector<Encoder::Feature> features;
    for (std::uint32_t f = 0; f < 2; ++f) {
        Encoder::Feature feature;
        feature.id = f;
        feature.geometry.type = GeometryType::POLYGON;
        const auto x = static_cast<std::int32_t>(f) * 100;
        feature.geometry.coordinates = {{.x = x, .y = 0}, {.x = x + 10, .y = 0}, {.x = x + 10, .y = 70'000}};
        for (int i = 0; i < 40; ++i) {
            feature.geometry.coordinates.push_back({.x = x + 10, .y = 70'000});
        }
        feature.geometry.coordinates.push_back({.x = x, .y = 70'000});
        feature.geometry.ringSizes.push_back(static_cast<std::uint32_t>(feature.geometry.coordinates.size()));
        features.push_back(std::move(feature));
    }
    const auto layer = makeLayer("oceans", std::move(features));

    EncoderConfig plainConfig;
    plainConfig.geometryEncodingOption = IntegerEncodingOption::PLAIN;
    plainConfig.geometryTopologyEncodingOption = IntegerEncodingOption::AUTO;

    Encoder encoder;
    const auto autoTile = encoder.encode({layer});
    const auto plainTile = encoder.encode({layer}, plainConfig);
    EXPECT_EQ(autoTile, plainTile);
}

TEST(Encode, MortonVertexDictionaryWithFastPfor) {
    // 300 points on 30 distinct positions, which makes the Morton dictionary the smallest vertex layout.
    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 300; ++i) {
        features.push_back(makePointFeature(i, {.x = ((i % 10) * 400) + (i % 3), .y = (i % 6) * 650}));
    }

    EncoderConfig config;
    config.includeIds = false;
    config.sortFeatures = false;
    config.useFastPfor = true;
    const auto bytes = Encoder().encode({makeLayer("grid", features)}, config);

    const auto vertexStream = decodeVertexStreamMetadata(bytes);
    ASSERT_TRUE(vertexStream);
    ASSERT_EQ(vertexStream->getLogicalStreamType()->getDictionaryType(), metadata::stream::DictionaryType::MORTON);
    EXPECT_EQ(vertexStream->getPhysicalLevelTechnique(), metadata::stream::PhysicalLevelTechnique::FAST_PFOR);

    const auto tile = Decoder().decode({reinterpret_cast<const char*>(bytes.data()), bytes.size()});
    const auto* decoded = tile.getLayer("grid");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), features.size());
    for (std::size_t i = 0; i < features.size(); ++i) {
        const auto& point = dynamic_cast<const geometry::Point&>(decoded->getFeatures()[i].getGeometry());
        EXPECT_EQ(static_cast<int>(point.getCoordinate().x), features[i].geometry.coordinates[0].x) << "feature " << i;
        EXPECT_EQ(static_cast<int>(point.getCoordinate().y), features[i].geometry.coordinates[0].y) << "feature " << i;
    }
}

TEST(Encode, MortonCodesUsingTheTopBit) {
    // With y = 32768 the Morton codes use bit 31: (0, 32768) and (1, 32768) are 0x80000000 and 0x80000001,
    // and (0, 32767) is 0x2AAAAAAA. Thirty distinct points make the Morton dictionary smaller than the
    // Hilbert and plain layouts for both varint and FastPFOR, while keeping those top-bit deltas first.
    std::vector<Encoder::Vertex> highSet;
    for (int x = 0; x < 30; ++x) {
        highSet.push_back({.x = x, .y = 32768});
    }
    std::vector<Encoder::Vertex> crossingSet = {{.x = 0, .y = 32767}};
    for (int x = 0; x < 29; ++x) {
        crossingSet.push_back({.x = x, .y = 32768});
    }
    const std::vector<std::vector<Encoder::Vertex>> pointSets = {highSet, crossingSet};

    for (const bool useFastPfor : {false, true}) {
        for (const auto& points : pointSets) {
            std::vector<Encoder::Feature> features;
            for (std::size_t i = 0; i < 300; ++i) {
                features.push_back(makePointFeature(i, points[i % points.size()]));
            }

            EncoderConfig config;
            config.includeIds = false;
            config.sortFeatures = false;
            config.useFastPfor = useFastPfor;
            const auto bytes = Encoder().encode({makeLayer("top", features)}, config);

            const auto vertexStream = decodeVertexStreamMetadata(bytes);
            ASSERT_TRUE(vertexStream);
            const auto dictType = vertexStream->getLogicalStreamType()->getDictionaryType();
            ASSERT_EQ(dictType, metadata::stream::DictionaryType::MORTON);

            const auto tile = Decoder().decode({reinterpret_cast<const char*>(bytes.data()), bytes.size()});
            const auto* decoded = tile.getLayer("top");
            ASSERT_TRUE(decoded);
            ASSERT_EQ(decoded->getFeatures().size(), features.size());
            for (std::size_t i = 0; i < features.size(); ++i) {
                const auto& point = dynamic_cast<const geometry::Point&>(decoded->getFeatures()[i].getGeometry());
                EXPECT_EQ(static_cast<int>(point.getCoordinate().x), features[i].geometry.coordinates[0].x);
                EXPECT_EQ(static_cast<int>(point.getCoordinate().y), features[i].geometry.coordinates[0].y);
            }
        }
    }
}

// --- Feature sorting ---

TEST(Encode, FeatureSortingPoints) {
    std::vector<Encoder::Vertex> positions = {
        {.x = 3000, .y = 3000},
        {.x = 100, .y = 100},
        {.x = 2000, .y = 500},
        {.x = 500, .y = 3500},
        {.x = 1500, .y = 1500},
        {.x = 3500, .y = 100},
        {.x = 200, .y = 2000},
        {.x = 2500, .y = 2500},
        {.x = 800, .y = 800},
        {.x = 3200, .y = 1800},
    };

    std::vector<Encoder::Feature> features;
    features.reserve(positions.size());
    for (std::size_t i = 0; i < positions.size(); ++i) {
        features.push_back(makePointFeature(i + 1,
                                            positions[i],
                                            {
                                                {"name", std::string("P" + std::to_string(i))},
                                            }));
    }
    auto layer = makeLayer("sorted_points", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("sorted_points");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), positions.size());

    std::map<std::uint64_t, const mlt::Feature*> byId;
    for (const auto& f : decoded->getFeatures()) {
        if (const auto id = f.getID(); id) {
            byId[*id] = &f;
        }
    }

    for (std::size_t i = 0; i < positions.size(); ++i) {
        const auto& pt = dynamic_cast<const geometry::Point&>(byId.at(i + 1)->getGeometry());
        EXPECT_EQ(static_cast<int>(pt.getCoordinate().x), positions[i].x);
        EXPECT_EQ(static_cast<int>(pt.getCoordinate().y), positions[i].y);
    }

    int32_t minV = INT32_MAX, maxV = INT32_MIN;
    for (const auto& p : positions) {
        minV = std::min({minV, p.x, p.y});
        maxV = std::max({maxV, p.x, p.y});
    }
    const HilbertCurve curve(minV, maxV);
    std::uint32_t prevHilbert = 0; // NOLINT(misc-const-correctness)
    std::uint32_t index = 0;       // NOLINT(misc-const-correctness)
    for (const auto& f : decoded->getFeatures()) {
        const auto& pt = dynamic_cast<const geometry::Point&>(f.getGeometry());
        const auto h = curve.encode({pt.getCoordinate().x, pt.getCoordinate().y});
        EXPECT_GE(h, prevHilbert) << "features not in Hilbert order at feature index " << index << " id=" << *f.getID();
        prevHilbert = h;
    }
}

TEST(Encode, FeatureSortingLineStrings) {
    std::vector<std::pair<Encoder::Vertex, Encoder::Vertex>> segments = {
        {{.x = 3000, .y = 3000}, {.x = 3100, .y = 3100}},
        {{.x = 100, .y = 100}, {.x = 200, .y = 200}},
        {{.x = 2000, .y = 500}, {.x = 2100, .y = 600}},
        {{.x = 500, .y = 3500}, {.x = 600, .y = 3600}},
        {{.x = 1500, .y = 1500}, {.x = 1600, .y = 1600}},
    };

    std::vector<Encoder::Feature> features;
    for (std::size_t i = 0; i < segments.size(); ++i) {
        Encoder::Feature f;
        f.id = i + 1;
        f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
        f.geometry.coordinates = {segments[i].first, segments[i].second};
        features.push_back(std::move(f));
    }
    auto layer = makeLayer("sorted_lines", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("sorted_lines");
    ASSERT_TRUE(decoded);

    std::map<std::uint64_t, const mlt::Feature*> byId;
    for (const auto& f : decoded->getFeatures()) {
        if (const auto id = f.getID(); id) {
            byId[*id] = &f;
        }
    }

    for (std::size_t i = 0; i < segments.size(); ++i) {
        const auto& ls = dynamic_cast<const geometry::LineString&>(byId.at(i + 1)->getGeometry());
        EXPECT_EQ(static_cast<int>(ls.getCoordinates()[0].x), segments[i].first.x);
        EXPECT_EQ(static_cast<int>(ls.getCoordinates()[0].y), segments[i].first.y);
    }

    int32_t minV = INT32_MAX, maxV = INT32_MIN;
    for (const auto& [a, b] : segments) {
        minV = std::min({minV, a.x, a.y, b.x, b.y});
        maxV = std::max({maxV, a.x, a.y, b.x, b.y});
    }
    const HilbertCurve curve(minV, maxV);
    std::uint32_t prevHilbert = 0;
    for (const auto& f : decoded->getFeatures()) {
        const auto& ls = dynamic_cast<const geometry::LineString&>(f.getGeometry());
        auto h = curve.encode(ls.getCoordinates()[0]);
        EXPECT_GE(h, prevHilbert) << "lines not in Hilbert order at id=" << f.getID();
        prevHilbert = h;
    }
}

TEST(Encode, NoSortingForMixedTypes) {
    Encoder::Layer layer;
    layer.name = "mixed";
    layer.extent = 4096;

    Encoder::Feature f2;
    f2.id = 2;
    f2.geometry.type = metadata::tileset::GeometryType::LINESTRING;
    f2.geometry.coordinates = {{.x = 100, .y = 100}, {.x = 200, .y = 200}};

    layer.features.push_back(makePointFeature(1, {.x = 3000, .y = 3000}));
    layer.features.push_back(std::move(f2));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("mixed");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures()[0].getID(), 1u);
    EXPECT_EQ(decoded->getFeatures()[1].getID(), 2u);
}

// --- Struct columns ---

TEST(Encode, StructColumnRoundtrip) {
    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 50; ++i) {
        Encoder::Feature f;
        f.id = i;
        f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
        f.geometry.coordinates = {{.x = i * 10, .y = i * 20}, {.x = (i * 10) + 5, .y = (i * 20) + 5}};

        Encoder::StructValue names;
        names["default"] = "Road " + std::to_string(i);
        if (i % 3 == 0) {
            names["en"] = "Road " + std::to_string(i);
        }
        if (i % 5 == 0) {
            names["de"] = "Strasse " + std::to_string(i);
        }
        f.properties["name"] = std::move(names);
        f.properties["class"] = std::string(i % 2 == 0 ? "primary" : "secondary");
        features.push_back(std::move(f));
    }

    auto tile = encodeDecode({makeLayer("roads", std::move(features))});
    const auto* decoded = tile.getLayer("roads");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 50u);

    const auto& props = decoded->getProperties();
    EXPECT_TRUE(props.contains("namedefault"));
    EXPECT_TRUE(props.contains("nameen"));
    EXPECT_TRUE(props.contains("namede"));

    std::map<std::uint64_t, std::size_t> idToIdx;
    for (std::size_t i = 0; i < decoded->getFeatures().size(); ++i) {
        const auto& f = decoded->getFeatures()[i];
        if (const auto id = f.getID(); id) {
            idToIdx[*id] = i;
        }
    }

    for (int i = 0; i < 50; ++i) {
        auto idx = static_cast<std::uint32_t>(idToIdx.at(i));
        EXPECT_EQ(std::get<std::string_view>(*props.at("namedefault").getProperty(idx)), "Road " + std::to_string(i));

        auto enName = props.at("nameen").getProperty(idx);
        if (i % 3 == 0) {
            EXPECT_EQ(std::get<std::string_view>(*enName), "Road " + std::to_string(i));
        } else {
            EXPECT_FALSE(enName.has_value());
        }

        auto deName = props.at("namede").getProperty(idx);
        if (i % 5 == 0) {
            EXPECT_EQ(std::get<std::string_view>(*deName), "Strasse " + std::to_string(i));
        } else {
            EXPECT_FALSE(deName.has_value());
        }
    }
}

// --- Pre-tessellation ---

TEST(Encode, PretessellatedPolygonRoundtrip) {
    Encoder::Layer layer;
    layer.name = "buildings";
    layer.extent = 4096;

    {
        Encoder::Feature f;
        f.id = 1;
        f.geometry.type = metadata::tileset::GeometryType::POLYGON;
        f.geometry.coordinates = {
            {.x = 100, .y = 100}, {.x = 200, .y = 100}, {.x = 200, .y = 200}, {.x = 100, .y = 200}};
        f.geometry.ringSizes = {4};
        f.properties["height"] = std::int32_t{10};
        layer.features.push_back(std::move(f));
    }

    {
        Encoder::Feature f;
        f.id = 2;
        f.geometry.type = metadata::tileset::GeometryType::POLYGON;
        f.geometry.coordinates = {{.x = 0, .y = 0},
                                  {.x = 400, .y = 0},
                                  {.x = 400, .y = 400},
                                  {.x = 0, .y = 400},
                                  {.x = 100, .y = 100},
                                  {.x = 300, .y = 100},
                                  {.x = 300, .y = 300},
                                  {.x = 100, .y = 300}};
        f.geometry.ringSizes = {4, 4};
        f.properties["height"] = std::int32_t{20};
        layer.features.push_back(std::move(f));
    }

    EncoderConfig config;
    config.preTessellate = true;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);
    const auto* decoded = tile.getLayer("buildings");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 2u);

    // Simple quad -> 2 triangles = 6 indices
    EXPECT_EQ(decoded->getFeatures()[0].getGeometry().getTriangles().size(), 6u);
    for (auto idx : decoded->getFeatures()[0].getGeometry().getTriangles()) {
        EXPECT_LT(idx, 4u);
    }

    // Quad with hole -> 8 triangles = 24 indices
    EXPECT_EQ(decoded->getFeatures()[1].getGeometry().getTriangles().size(), 24u);
    for (auto idx : decoded->getFeatures()[1].getGeometry().getTriangles()) {
        EXPECT_LT(idx, 8u);
    }
}

TEST(Encode, PretessellatedMultiPolygonCrossValidation) {
    // Cross-validates against Java TessellationUtilsTest.tessellateMultiPolygon_PolygonsWithoutHoles
    Encoder::Layer layer;
    layer.name = "landuse";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::MULTIPOLYGON;
    f.geometry.parts = {
        {{.x = 0, .y = 0}, {.x = 10, .y = 0}, {.x = 10, .y = 10}, {.x = 0, .y = 10}},
        {{.x = 20, .y = 20}, {.x = 40, .y = 20}, {.x = 40, .y = 40}, {.x = 20, .y = 40}},
    };
    f.geometry.partRingSizes = {{4}, {4}};
    layer.features.push_back(std::move(f));

    EncoderConfig config;
    config.preTessellate = true;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);

    // 4 triangles = 12 indices (Java expected: [3,0,1, 1,2,3, 7,4,5, 5,6,7])
    auto triangles = tile.getLayer("landuse")->getFeatures()[0].getGeometry().getTriangles();
    EXPECT_EQ(triangles.size(), 12u);
    for (auto idx : triangles) {
        EXPECT_LT(idx, 8u);
    }
}

TEST(Encode, PretessellatedMultiPolygonWithHoles) {
    // Cross-validates against Java TessellationUtilsTest.tessellateMultiPolygon_PolygonsWithHoles
    Encoder::Layer layer;
    layer.name = "landuse";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::MULTIPOLYGON;
    f.geometry.parts = {
        {{.x = 0, .y = 0},
         {.x = 10, .y = 0},
         {.x = 10, .y = 10},
         {.x = 0, .y = 10},
         {.x = 5, .y = 5},
         {.x = 5, .y = 7},
         {.x = 7, .y = 7},
         {.x = 7, .y = 5}},
        {{.x = 20, .y = 20}, {.x = 40, .y = 20}, {.x = 40, .y = 40}, {.x = 20, .y = 40}},
    };
    f.geometry.partRingSizes = {{4, 4}, {4}};
    layer.features.push_back(std::move(f));

    EncoderConfig config;
    config.preTessellate = true;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);

    // 10 triangles = 30 indices
    EXPECT_EQ(tile.getLayer("landuse")->getFeatures()[0].getGeometry().getTriangles().size() / 3, 10u);
}

TEST(Encode, PretessellatedSkippedForMixedGeometry) {
    Encoder::Layer layer;
    layer.name = "mixed";
    layer.extent = 4096;

    Encoder::Feature poly;
    poly.id = 1;
    poly.geometry.type = metadata::tileset::GeometryType::POLYGON;
    poly.geometry.coordinates = {{.x = 0, .y = 0}, {.x = 10, .y = 0}, {.x = 10, .y = 10}, {.x = 0, .y = 10}};
    poly.geometry.ringSizes = {4};
    layer.features.push_back(std::move(poly));

    Encoder::Feature line;
    line.id = 2;
    line.geometry.type = metadata::tileset::GeometryType::LINESTRING;
    line.geometry.coordinates = {{.x = 0, .y = 0}, {.x = 10, .y = 10}};
    layer.features.push_back(std::move(line));

    EncoderConfig config;
    config.preTessellate = true;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);
    ASSERT_EQ(tile.getLayer("mixed")->getFeatures().size(), 2u);
}

// --- Fixture helpers ---

std::vector<char> loadFile(const std::filesystem::path& path) {
    std::ifstream file(path, std::ios::binary | std::ios::ate);
    if (!file.is_open()) {
        return {};
    }
    const auto size = file.tellg();
    file.seekg(0);
    std::vector<char> buffer(size);
    file.read(buffer.data(), size);
    return buffer;
}

std::filesystem::path fixtureBasePath() {
    for (const auto& base : {"../test/expected/0x01/",
                             "../../test/expected/0x01/",
                             "../../../test/expected/0x01/",
                             "test/expected/0x01/"}) {
        if (std::filesystem::exists(base)) {
            return base;
        }
    }
    return {};
}

std::vector<char> loadFixture(const std::string& relativePath) {
    const auto base = fixtureBasePath();
    return base.empty() ? std::vector<char>{} : loadFile(base / relativePath);
}

std::vector<std::string> discoverFixtures(const std::string& subdir) {
    std::vector<std::string> result;
    const auto base = fixtureBasePath();
    if (!base.empty()) {
        std::error_code ec;
        for (const auto& entry : std::filesystem::directory_iterator(base / subdir, ec)) {
            if (!ec && entry.path().extension() == ".mlt") {
                result.push_back(entry.path().filename().string());
            }
        }
        std::ranges::sort(result);
    }
    return result;
}

Encoder::Vertex toEncVertex(const Coordinate& c) {
    return {.x = static_cast<std::int32_t>(c.x), .y = static_cast<std::int32_t>(c.y)};
}

Encoder::Layer decodedToEncoderLayer(const Layer& decoded) {
    Encoder::Layer layer;
    layer.name = decoded.getName();
    layer.extent = decoded.getExtent();

    const auto& props = decoded.getProperties();
    std::vector<std::string> propNames;
    for (const auto& [name, _] : props) {
        propNames.push_back(name);
    }

    for (std::size_t fi = 0; fi < decoded.getFeatures().size(); ++fi) {
        const auto& feat = decoded.getFeatures()[fi];
        Encoder::Feature ef;
        // Always copy: `Encoder::Feature::id` defaults to 0, which would invent IDs for features without one
        ef.id = feat.getID();

        const auto& geom = feat.getGeometry();
        ef.geometry.type = geom.type;

        switch (geom.type) {
            case metadata::tileset::GeometryType::POINT: {
                const auto& pt = dynamic_cast<const geometry::Point&>(geom);
                ef.geometry.coordinates = {toEncVertex(pt.getCoordinate())};
                break;
            }
            case metadata::tileset::GeometryType::LINESTRING: {
                const auto& ls = dynamic_cast<const geometry::LineString&>(geom);
                for (const auto& c : ls.getCoordinates()) {
                    ef.geometry.coordinates.push_back(toEncVertex(c));
                }
                break;
            }
            case metadata::tileset::GeometryType::POLYGON: {
                const auto& poly = dynamic_cast<const geometry::Polygon&>(geom);
                for (const auto& ring : poly.getRings()) {
                    auto count = ring.size();
                    if (count > 1 && ring.front() == ring.back()) {
                        --count;
                    }
                    ef.geometry.ringSizes.push_back(static_cast<std::uint32_t>(count));
                    for (std::size_t j = 0; j < count; ++j) {
                        ef.geometry.coordinates.push_back(toEncVertex(ring[j]));
                    }
                }
                break;
            }
            case metadata::tileset::GeometryType::MULTIPOINT: {
                const auto& mp = dynamic_cast<const geometry::MultiPoint&>(geom);
                for (const auto& c : mp.getCoordinates()) {
                    ef.geometry.coordinates.push_back(toEncVertex(c));
                }
                break;
            }
            case metadata::tileset::GeometryType::MULTILINESTRING: {
                const auto& mls = dynamic_cast<const geometry::MultiLineString&>(geom);
                for (const auto& ls : mls.getLineStrings()) {
                    std::vector<Encoder::Vertex> part;
                    part.reserve(ls.size());
                    for (const auto& c : ls) {
                        part.push_back(toEncVertex(c));
                    }
                    ef.geometry.parts.push_back(std::move(part));
                }
                break;
            }
            case metadata::tileset::GeometryType::MULTIPOLYGON: {
                const auto& mpoly = dynamic_cast<const geometry::MultiPolygon&>(geom);
                for (const auto& polygon : mpoly.getPolygons()) {
                    std::vector<Encoder::Vertex> partVerts;
                    std::vector<std::uint32_t> ringSizes;
                    for (const auto& ring : polygon) {
                        auto count = ring.size();
                        if (count > 1 && ring.front() == ring.back()) {
                            --count;
                        }
                        ringSizes.push_back(static_cast<std::uint32_t>(count));
                        for (std::size_t j = 0; j < count; ++j) {
                            partVerts.push_back(toEncVertex(ring[j]));
                        }
                    }
                    ef.geometry.parts.push_back(std::move(partVerts));
                    ef.geometry.partRingSizes.push_back(std::move(ringSizes));
                }
                break;
            }
        }

        for (const auto& name : propNames) {
            const auto& pp = props.at(name);
            auto val = pp.getProperty(static_cast<std::uint32_t>(fi));
            if (!val.has_value()) {
                continue;
            }
            // NOLINTBEGIN(bugprone-branch-clone)
            std::visit(
                [&](const auto& v) {
                    using T = std::decay_t<decltype(v)>;
                    if constexpr (std::is_same_v<T, std::nullptr_t>) {
                    } else if constexpr (std::is_same_v<T, std::string_view>) {
                        ef.properties[name] = std::string(v);
                    } else if constexpr (std::is_same_v<T, std::optional<bool>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else if constexpr (std::is_same_v<T, std::optional<std::int32_t>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else if constexpr (std::is_same_v<T, std::optional<std::int64_t>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else if constexpr (std::is_same_v<T, std::optional<std::uint32_t>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else if constexpr (std::is_same_v<T, std::optional<std::uint64_t>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else if constexpr (std::is_same_v<T, std::optional<float>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else if constexpr (std::is_same_v<T, std::optional<double>>) {
                        if (v) {
                            ef.properties[name] = *v;
                        }
                    } else {
                        ef.properties[name] = v;
                    }
                },
                *val);
            // NOLINTEND(bugprone-branch-clone)
        }

        layer.features.push_back(std::move(ef));
    }
    return layer;
}

void compareDecodedTiles(const Layer& a, const Layer& b, bool sortedByEncoder) {
    ASSERT_EQ(a.getName(), b.getName());
    ASSERT_EQ(a.getExtent(), b.getExtent());
    ASSERT_EQ(a.getFeatures().size(), b.getFeatures().size());

    std::map<std::uint64_t, std::size_t> bById;
    bool hasIds = true;
    bool hasDuplicateIds = false;
    for (std::size_t i = 0; i < b.getFeatures().size(); ++i) {
        const auto& feature = b.getFeatures()[i];
        if (const auto id = feature.getID(); id) {
            const auto [_, inserted] = bById.try_emplace(*id, i);
            if (!inserted) {
                hasDuplicateIds = true;
            }
        } else {
            hasIds = false;
        }
    }

    for (std::size_t ai = 0; ai < a.getFeatures().size(); ++ai) {
        const auto& fa = a.getFeatures()[ai];
        const std::size_t bi = (!hasIds || hasDuplicateIds || sortedByEncoder) ? ai : bById.at(*fa.getID());

        const auto& fb = b.getFeatures()[bi];

        ASSERT_EQ(fa.getGeometry().type, fb.getGeometry().type) << "geometry type mismatch for id=" << fa.getID();

        switch (fa.getGeometry().type) {
            case metadata::tileset::GeometryType::POINT: {
                const auto& pa = dynamic_cast<const geometry::Point&>(fa.getGeometry());
                const auto& pb = dynamic_cast<const geometry::Point&>(fb.getGeometry());
                EXPECT_FLOAT_EQ(pa.getCoordinate().x, pb.getCoordinate().x);
                EXPECT_FLOAT_EQ(pa.getCoordinate().y, pb.getCoordinate().y);
                break;
            }
            case metadata::tileset::GeometryType::LINESTRING: {
                const auto& la = dynamic_cast<const geometry::LineString&>(fa.getGeometry());
                const auto& lb = dynamic_cast<const geometry::LineString&>(fb.getGeometry());
                ASSERT_EQ(la.getCoordinates().size(), lb.getCoordinates().size());
                for (std::size_t j = 0; j < la.getCoordinates().size(); ++j) {
                    EXPECT_FLOAT_EQ(la.getCoordinates()[j].x, lb.getCoordinates()[j].x);
                    EXPECT_FLOAT_EQ(la.getCoordinates()[j].y, lb.getCoordinates()[j].y);
                }
                break;
            }
            case metadata::tileset::GeometryType::POLYGON: {
                const auto& pa = dynamic_cast<const geometry::Polygon&>(fa.getGeometry());
                const auto& pb = dynamic_cast<const geometry::Polygon&>(fb.getGeometry());
                ASSERT_EQ(pa.getRings().size(), pb.getRings().size());
                for (std::size_t r = 0; r < pa.getRings().size(); ++r) {
                    ASSERT_EQ(pa.getRings()[r].size(), pb.getRings()[r].size());
                    auto count = pa.getRings()[r].size();
                    if (count > 1 && pa.getRings()[r].front() == pa.getRings()[r].back()) {
                        --count;
                    }
                    for (std::size_t j = 0; j < count; ++j) {
                        EXPECT_FLOAT_EQ(pa.getRings()[r][j].x, pb.getRings()[r][j].x);
                        EXPECT_FLOAT_EQ(pa.getRings()[r][j].y, pb.getRings()[r][j].y);
                    }
                }
                break;
            }
            default:
                break;
        }

        for (const auto& [name, ppA] : a.getProperties()) {
            ASSERT_TRUE(b.getProperties().contains(name)) << "missing property " << name;
            const auto& ppB = b.getProperties().at(name);
            auto valA = ppA.getProperty(static_cast<std::uint32_t>(ai));
            auto valB = ppB.getProperty(static_cast<std::uint32_t>(bi));
            EXPECT_EQ(valA.has_value(), valB.has_value())
                << "property " << name << " presence mismatch for id=" << fa.getID();
            if (valA.has_value() && valB.has_value()) {
                EXPECT_EQ(valA->index(), valB->index())
                    << "property " << name << " type mismatch for id=" << fa.getID();
            }
        }
    }
}

// --- Cross-validation: decode Java fixture -> re-encode -> decode -> compare ---

struct SimpleFixtureParams {
    std::string path;
    metadata::tileset::GeometryType expectedType;
};

class CrossValidateJava : public ::testing::TestWithParam<SimpleFixtureParams> {};

TEST_P(CrossValidateJava, DecodeAndRoundtrip) {
    auto fixture = loadFixture(GetParam().path);
    ASSERT_FALSE(fixture.empty()) << "Fixture not found: " << GetParam().path;

    auto javaTile = Decoder().decode({fixture.data(), fixture.size()});
    const auto* javaLayer = javaTile.getLayer("layer");
    ASSERT_TRUE(javaLayer);
    ASSERT_EQ(javaLayer->getFeatures().size(), 1u);
    EXPECT_EQ(javaLayer->getFeatures()[0].getGeometry().type, GetParam().expectedType);

    auto encLayer = decodedToEncoderLayer(*javaLayer);
    auto reencoded = Encoder().encode({encLayer});
    ASSERT_FALSE(reencoded.empty());

    auto cppTile = Decoder().decode({reinterpret_cast<const char*>(reencoded.data()), reencoded.size()});
    const auto* cppLayer = cppTile.getLayer("layer");
    ASSERT_TRUE(cppLayer);
    compareDecodedTiles(*javaLayer, *cppLayer, true);
}

INSTANTIATE_TEST_SUITE_P(
    Simple,
    CrossValidateJava,
    ::testing::Values(SimpleFixtureParams{"simple/point-boolean.mlt", GeometryType::POINT},
                      SimpleFixtureParams{"simple/line-boolean.mlt", GeometryType::LINESTRING},
                      SimpleFixtureParams{"simple/polygon-boolean.mlt", GeometryType::POLYGON},
                      SimpleFixtureParams{"simple/multipoint-boolean.mlt", GeometryType::MULTIPOINT},
                      SimpleFixtureParams{"simple/multiline-boolean.mlt", GeometryType::MULTILINESTRING},
                      SimpleFixtureParams{"simple/multipolygon-boolean.mlt", GeometryType::MULTIPOLYGON}),
    [](const auto& info) {
        auto name = info.param.path;
        std::replace(name.begin(), name.end(), '/', '_');
        std::replace(name.begin(), name.end(), '.', '_');
        std::replace(name.begin(), name.end(), '-', '_');
        return name;
    });

// --- Byte-level cross-validation ---

void byteCompareFixtureTest(const std::string& fixturePath) {
    auto fixture = loadFixture(fixturePath);
    ASSERT_FALSE(fixture.empty()) << "Fixture not found: " << fixturePath;

    auto javaTile = Decoder().decode({fixture.data(), fixture.size()});

    std::vector<Encoder::Layer> encoderLayers;
    for (const auto& layer : javaTile.getLayers()) {
        encoderLayers.push_back(decodedToEncoderLayer(layer));
    }

    EncoderConfig config;
    config.sortFeatures = false;
    auto reencoded = Encoder().encode(encoderLayers, config);

    // The fixtures are written by the Rust encoder, which counts a stream's metadata when it picks an integer encoding.
    // This encoder only compares the encoded values, so it may pick RLE where the two extra metadata varints make
    // the stream a byte or two larger.
    constexpr std::size_t rleMetadataAllowance = 2;
    EXPECT_LE(reencoded.size(), fixture.size() + rleMetadataAllowance)
        << "C++ encoder output larger than the fixture for " << fixturePath;

    auto cppTile = Decoder().decode({reinterpret_cast<const char*>(reencoded.data()), reencoded.size()});
    for (const auto& javaLayer : javaTile.getLayers()) {
        const auto* cppLayer = cppTile.getLayer(javaLayer.getName());
        ASSERT_TRUE(cppLayer);
        compareDecodedTiles(javaLayer, *cppLayer, true);
    }
}

TEST(ByteCompare, PointBoolean) {
    byteCompareFixtureTest("simple/point-boolean.mlt");
}
TEST(ByteCompare, LineBoolean) {
    byteCompareFixtureTest("simple/line-boolean.mlt");
}
TEST(ByteCompare, PolygonBoolean) {
    byteCompareFixtureTest("simple/polygon-boolean.mlt");
}
TEST(ByteCompare, MultiPointBoolean) {
    byteCompareFixtureTest("simple/multipoint-boolean.mlt");
}
TEST(ByteCompare, MultiLineBoolean) {
    byteCompareFixtureTest("simple/multiline-boolean.mlt");
}
TEST(ByteCompare, MultiPolygonBoolean) {
    byteCompareFixtureTest("simple/multipolygon-boolean.mlt");
}

// --- Struct column OMT cross-validation ---

TEST(CrossValidate, StructColumnOMTRoundtrip) {
    auto fixture = loadFixture("omt/2_2_2.mlt");
    ASSERT_FALSE(fixture.empty()) << "Fixture not found";

    auto javaTile = Decoder().decode({fixture.data(), fixture.size()});
    const auto* javaLayer = javaTile.getLayer("water_name");
    ASSERT_TRUE(javaLayer);
    ASSERT_GT(javaLayer->getFeatures().size(), 0u);

    const auto& javaProps = javaLayer->getProperties();

    std::set<std::string> structChildNames;
    for (const auto& [name, _] : javaProps) {
        if (name.starts_with("name")) {
            structChildNames.insert(name.substr(4));
        }
    }
    ASSERT_GT(structChildNames.size(), 5u);

    Encoder::Layer encLayer;
    encLayer.name = javaLayer->getName();
    encLayer.extent = javaLayer->getExtent();

    for (std::size_t fi = 0; fi < javaLayer->getFeatures().size(); ++fi) {
        const auto& feat = javaLayer->getFeatures()[fi];
        Encoder::Feature ef;
        // Always copy: `Encoder::Feature::id` defaults to 0, which would invent IDs for features without one
        ef.id = feat.getID();

        const auto& geom = feat.getGeometry();
        ef.geometry.type = geom.type;
        switch (geom.type) {
            case metadata::tileset::GeometryType::POINT: {
                const auto& pt = dynamic_cast<const geometry::Point&>(geom);
                ef.geometry.coordinates = {toEncVertex(pt.getCoordinate())};
                break;
            }
            case metadata::tileset::GeometryType::LINESTRING: {
                const auto& ls = dynamic_cast<const geometry::LineString&>(geom);
                for (const auto& c : ls.getCoordinates()) {
                    ef.geometry.coordinates.push_back(toEncVertex(c));
                }
                break;
            }
            default:
                break;
        }

        Encoder::StructValue nameStruct;
        for (const auto& childName : structChildNames) {
            auto it = javaProps.find("name" + childName);
            if (it == javaProps.end()) {
                continue;
            }
            auto val = it->second.getProperty(static_cast<std::uint32_t>(fi));
            if (!val.has_value()) {
                continue;
            }
            if (auto* sv = std::get_if<std::string_view>(&*val)) {
                nameStruct[childName] = std::string(*sv);
            }
        }
        if (!nameStruct.empty()) {
            ef.properties["name"] = std::move(nameStruct);
        }

        for (const auto& propName : {"class", "intermittent"}) {
            if (!javaProps.contains(propName)) {
                continue;
            }
            auto val = javaProps.at(propName).getProperty(static_cast<std::uint32_t>(fi));
            if (!val.has_value()) {
                continue;
            }
            if (auto* sv = std::get_if<std::string_view>(&*val)) {
                ef.properties[propName] = std::string(*sv);
            } else if (auto* bv = std::get_if<bool>(&*val)) {
                ef.properties[propName] = *bv;
            }
        }

        encLayer.features.push_back(std::move(ef));
    }

    EncoderConfig config;
    config.sortFeatures = false;
    auto reencoded = Encoder().encode({encLayer}, config);
    ASSERT_FALSE(reencoded.empty());

    auto cppTile = Decoder().decode({reinterpret_cast<const char*>(reencoded.data()), reencoded.size()});
    const auto* cppLayer = cppTile.getLayer("water_name");
    ASSERT_TRUE(cppLayer);
    ASSERT_EQ(cppLayer->getFeatures().size(), javaLayer->getFeatures().size());

    const auto& cppProps = cppLayer->getProperties();
    for (const auto& childName : structChildNames) {
        const auto propName = "name" + childName;
        ASSERT_TRUE(cppProps.contains(propName)) << "missing: " << propName;

        const auto& javaPP = javaProps.at(propName);
        const auto& cppPP = cppProps.at(propName);

        for (std::size_t fi = 0; fi < javaLayer->getFeatures().size(); ++fi) {
            auto javaId = javaLayer->getFeatures()[fi].getID();
            std::size_t cppIdx = 0;
            for (std::size_t ci = 0; ci < cppLayer->getFeatures().size(); ++ci) {
                if (cppLayer->getFeatures()[ci].getID() == javaId) {
                    cppIdx = ci;
                    break;
                }
            }

            auto javaVal = javaPP.getProperty(static_cast<std::uint32_t>(fi));
            auto cppVal = cppPP.getProperty(static_cast<std::uint32_t>(cppIdx));
            EXPECT_EQ(javaVal.has_value(), cppVal.has_value()) << propName << " id=" << javaId;
            if (javaVal.has_value() && cppVal.has_value()) {
                auto* jSV = std::get_if<std::string_view>(&*javaVal);
                auto* cSV = std::get_if<std::string_view>(&*cppVal);
                ASSERT_TRUE(jSV && cSV) << propName << " id=" << javaId;
                EXPECT_EQ(*jSV, *cSV) << propName << " id=" << javaId;
            }
        }
    }
}

// --- Parameterized corpus re-encode tests ---

void reencodeRoundtrip(const std::string& subdir, const std::string& filename) {
    auto fixture = loadFixture(subdir + "/" + filename);
    ASSERT_FALSE(fixture.empty()) << "Fixture not found: " << filename;

    auto javaTile = Decoder().decode({fixture.data(), fixture.size()});

    std::vector<Encoder::Layer> encoderLayers;
    for (const auto& layer : javaTile.getLayers()) {
        encoderLayers.push_back(decodedToEncoderLayer(layer));
    }
    ASSERT_FALSE(encoderLayers.empty());

    EncoderConfig config;
    config.sortFeatures = false;
    auto encoded = Encoder().encode(encoderLayers, config);
    ASSERT_FALSE(encoded.empty());

    auto redecodedTile = Decoder().decode({reinterpret_cast<const char*>(encoded.data()), encoded.size()});

    for (const auto& javaLayer : javaTile.getLayers()) {
        const auto* reLayer = redecodedTile.getLayer(javaLayer.getName());
        ASSERT_TRUE(reLayer) << "Missing layer " << javaLayer.getName();
        ASSERT_EQ(javaLayer.getFeatures().size(), reLayer->getFeatures().size());
        compareDecodedTiles(javaLayer, *reLayer, false);
    }
}

std::string sanitizeFixtureName(const ::testing::TestParamInfo<std::string>& info) {
    auto name = info.param;
    std::ranges::replace(name, '.', '_');
    std::ranges::replace(name, '-', '_');
    return name;
}

// NOLINTBEGIN(bugprone-macro-parentheses)
#define REENCODE_CORPUS_SUITE(SuiteName, subdir)                       \
    class SuiteName : public ::testing::TestWithParam<std::string> {}; \
    TEST_P(SuiteName, Roundtrip) {                                     \
        reencodeRoundtrip(subdir, GetParam());                         \
    }                                                                  \
    INSTANTIATE_TEST_SUITE_P(All, SuiteName, ::testing::ValuesIn(discoverFixtures(subdir)), sanitizeFixtureName)
// NOLINTEND(bugprone-macro-parentheses)

REENCODE_CORPUS_SUITE(ReencodeOMT, "omt");
REENCODE_CORPUS_SUITE(ReencodeBing, "bing");
REENCODE_CORPUS_SUITE(ReencodeAmazon, "amazon");
REENCODE_CORPUS_SUITE(ReencodeAmazonHere, "amazon_here");

// --- Sorted re-encode ---

std::string featureFingerprint(const Encoder::Feature& f) {
    const auto idValue = f.id.value_or(0);
    std::string fp = std::to_string(idValue) + "|" + std::to_string(static_cast<int>(f.geometry.type));
    for (const auto& v : f.geometry.coordinates) {
        fp += "|" + std::to_string(v.x) + "," + std::to_string(v.y);
    }
    return fp;
}

void reencodeRoundtripSorted(const std::string& subdir, const std::string& filename) {
    auto fixture = loadFixture(subdir + "/" + filename);
    ASSERT_FALSE(fixture.empty()) << "Fixture not found: " << filename;

    auto javaTile = Decoder().decode({fixture.data(), fixture.size()});

    std::vector<Encoder::Layer> originalLayers;
    for (const auto& layer : javaTile.getLayers()) {
        originalLayers.push_back(decodedToEncoderLayer(layer));
    }
    ASSERT_FALSE(originalLayers.empty());

    EncoderConfig config;
    config.sortFeatures = true;
    auto encoded = Encoder().encode(originalLayers, config);
    ASSERT_FALSE(encoded.empty());

    auto redecodedTile = Decoder().decode({reinterpret_cast<const char*>(encoded.data()), encoded.size()});

    for (const auto& origLayer : originalLayers) {
        const auto* reDecodedLayer = redecodedTile.getLayer(origLayer.name);
        ASSERT_TRUE(reDecodedLayer) << "Missing layer " << origLayer.name;
        auto reEncoderLayer = decodedToEncoderLayer(*reDecodedLayer);

        ASSERT_EQ(origLayer.features.size(), reEncoderLayer.features.size());

        std::multimap<std::string, const Encoder::Feature*> origByFp, reByFp;
        for (const auto& f : origLayer.features) {
            origByFp.emplace(featureFingerprint(f), &f);
        }
        for (const auto& f : reEncoderLayer.features) {
            reByFp.emplace(featureFingerprint(f), &f);
        }

        for (auto itA = origByFp.begin(), itB = reByFp.begin(); itA != origByFp.end(); ++itA, ++itB) {
            ASSERT_EQ(itA->first, itB->first);
            ASSERT_EQ(itA->second->properties.size(), itB->second->properties.size());
        }
    }
}

class ReencodeOMTSorted : public ::testing::TestWithParam<std::string> {};
TEST_P(ReencodeOMTSorted, Roundtrip) {
    reencodeRoundtripSorted("omt", GetParam());
}
INSTANTIATE_TEST_SUITE_P(All, ReencodeOMTSorted, ::testing::ValuesIn(discoverFixtures("omt")), sanitizeFixtureName);

// --- Tessellated re-encode ---

void reencodeTessellated(const std::string& subdir, const std::string& filename) {
    auto fixture = loadFixture(subdir + "/" + filename);
    ASSERT_FALSE(fixture.empty()) << "Fixture not found: " << filename;

    auto javaTile = Decoder().decode({fixture.data(), fixture.size()});

    std::vector<Encoder::Layer> encoderLayers;
    for (const auto& layer : javaTile.getLayers()) {
        encoderLayers.push_back(decodedToEncoderLayer(layer));
    }
    ASSERT_FALSE(encoderLayers.empty());

    EncoderConfig config;
    config.sortFeatures = false;
    config.preTessellate = true;
    auto encoded = Encoder().encode(encoderLayers, config);
    ASSERT_FALSE(encoded.empty());

    auto redecodedTile = Decoder().decode({reinterpret_cast<const char*>(encoded.data()), encoded.size()});

    for (const auto& origLayer : encoderLayers) {
        const auto* reLayer = redecodedTile.getLayer(origLayer.name);
        ASSERT_TRUE(reLayer);
        ASSERT_EQ(origLayer.features.size(), reLayer->getFeatures().size());

        const bool allPoly = std::ranges::all_of(origLayer.features, [](const auto& f) {
            return f.geometry.type == GeometryType::POLYGON || f.geometry.type == GeometryType::MULTIPOLYGON;
        });

        if (allPoly && !origLayer.features.empty()) {
            for (const auto& feat : reLayer->getFeatures()) {
                EXPECT_FALSE(feat.getGeometry().getTriangles().empty())
                    << "Expected triangles in " << origLayer.name << " of " << filename;
            }
        }

        compareDecodedTiles(*javaTile.getLayer(origLayer.name), *reLayer, false);
    }
}

class ReencodeOMTTessellated : public ::testing::TestWithParam<std::string> {};
TEST_P(ReencodeOMTTessellated, Roundtrip) {
    reencodeTessellated("omt", GetParam());
}
INSTANTIATE_TEST_SUITE_P(All,
                         ReencodeOMTTessellated,
                         ::testing::ValuesIn(discoverFixtures("omt")),
                         sanitizeFixtureName);

TEST(Encode, TypePromotionInt32ToInt64) {
    auto layer = makeLayer("promo",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", std::int32_t{42}}}),
                               makePointFeature(2, {.x = 30, .y = 40}, {{"val", std::int64_t{9999999999LL}}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("promo");
    ASSERT_TRUE(decoded);
    const auto& prop = decoded->getProperties().at("val");
    EXPECT_EQ(prop.getType(), metadata::tileset::ScalarType::INT_64);
    EXPECT_EQ(unwrapProperty<std::int64_t>(*prop.getProperty(0)), 42);
    EXPECT_EQ(unwrapProperty<std::int64_t>(*prop.getProperty(1)), 9999999999LL);
}

TEST(Encode, TypePromotionInt64ThenInt32) {
    auto layer = makeLayer("promo_rev",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", std::int64_t{100LL}}}),
                               makePointFeature(2, {.x = 30, .y = 40}, {{"val", std::int32_t{200}}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("promo_rev");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getProperties().at("val").getType(), metadata::tileset::ScalarType::INT_64);
}

TEST(Encode, TypePromotionFloatToDouble) {
    auto layer = makeLayer("promo_float",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", 1.5f}}),
                               makePointFeature(2, {.x = 30, .y = 40}, {{"val", std::numbers::pi}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("promo_float");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getProperties().at("val").getType(), metadata::tileset::ScalarType::DOUBLE);
}

TEST(Encode, TypePromotionDoubleThenFloat) {
    auto layer = makeLayer("promo_dfloat",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", std::numbers::e}}),
                               makePointFeature(2, {.x = 30, .y = 40}, {{"val", 1.0f}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("promo_dfloat");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getProperties().at("val").getType(), metadata::tileset::ScalarType::DOUBLE);
}

TEST(Encode, TypePromotionMixedToString) {
    auto layer = makeLayer("mixed_types",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", std::int32_t{42}}}),
                               makePointFeature(2, {.x = 30, .y = 40}, {{"val", std::string("hello")}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("mixed_types");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getProperties().at("val").getType(), metadata::tileset::ScalarType::STRING);
    EXPECT_EQ(std::get<std::string_view>(*decoded->getProperties().at("val").getProperty(0)), "42");
    EXPECT_EQ(std::get<std::string_view>(*decoded->getProperties().at("val").getProperty(1)), "hello");
}

TEST(Encode, Uint64RleEncoding) {
    std::vector<Encoder::Feature> features;
    features.reserve(100);
    for (int i = 0; i < 100; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"big", 18000000000000000000ULL}}));
    }
    auto layer = makeLayer("u64rle", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("u64rle");
    ASSERT_TRUE(decoded);
    for (int i = 0; i < 100; ++i) {
        EXPECT_EQ(unwrapProperty<std::uint64_t>(*decoded->getProperties().at("big").getProperty(i)),
                  18000000000000000000ULL);
    }
}

TEST(Encode, Int64DeltaRle) {
    std::vector<Encoder::Feature> features;
    features.reserve(100);
    for (int i = 0; i < 100; ++i) {
        features.push_back(
            makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"val", std::int64_t{1000000000LL + (i * 100)}}}));
    }
    auto layer = makeLayer("i64delta", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("i64delta");
    ASSERT_TRUE(decoded);
    for (int i = 0; i < 100; ++i) {
        EXPECT_EQ(unwrapProperty<std::int64_t>(*decoded->getProperties().at("val").getProperty(i)),
                  1000000000LL + (i * 100));
    }
}

TEST(Encode, SignedInt64RleWithNegatives) {
    std::vector<Encoder::Feature> features;
    features.reserve(50);
    for (int i = 0; i < 50; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"val", std::int64_t{-999999999LL}}}));
    }
    for (int i = 50; i < 100; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"val", std::int64_t{999999999LL}}}));
    }
    auto layer = makeLayer("i64rle_signed", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("i64rle_signed");
    ASSERT_TRUE(decoded);
    for (int i = 0; i < 50; ++i) {
        EXPECT_EQ(unwrapProperty<std::int64_t>(*decoded->getProperties().at("val").getProperty(i)), -999999999LL);
    }
    for (int i = 50; i < 100; ++i) {
        EXPECT_EQ(unwrapProperty<std::int64_t>(*decoded->getProperties().at("val").getProperty(i)), 999999999LL);
    }
}

TEST(Encode, PretessellatedWithoutOutlinesProducesValidBinary) {
    Encoder::Layer layer;
    layer.name = "no_outlines";
    layer.extent = 4096;

    Encoder::Feature f;
    f.id = 1;
    f.geometry.type = metadata::tileset::GeometryType::POLYGON;
    f.geometry.coordinates = {{.x = 0, .y = 0}, {.x = 100, .y = 0}, {.x = 100, .y = 100}, {.x = 0, .y = 100}};
    f.geometry.ringSizes = {4};
    layer.features.push_back(std::move(f));

    EncoderConfig config;
    config.preTessellate = true;
    config.includeOutlines = false;
    config.sortFeatures = false;

    const Encoder encoder;
    auto bytes = encoder.encode({layer}, config);
    EXPECT_FALSE(bytes.empty());

    EncoderConfig configWithOutlines;
    configWithOutlines.preTessellate = true;
    configWithOutlines.includeOutlines = true;
    configWithOutlines.sortFeatures = false;
    auto bytesWithOutlines = encoder.encode({layer}, configWithOutlines);
    EXPECT_LT(bytes.size(), bytesWithOutlines.size());
}

TEST(Encode, MortonVertexDictionaryDisabled) {
    std::vector<Encoder::Vertex> sharedVerts = {
        {.x = 100, .y = 200},
        {.x = 300, .y = 400},
        {.x = 500, .y = 600},
        {.x = 700, .y = 800},
        {.x = 900, .y = 1000},
    };

    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 200; ++i) {
        Encoder::Feature f;
        f.id = i;
        f.geometry.type = metadata::tileset::GeometryType::LINESTRING;
        f.geometry.coordinates = {
            sharedVerts[i % sharedVerts.size()],
            sharedVerts[(i + 1) % sharedVerts.size()],
        };
        features.push_back(std::move(f));
    }
    auto layer = makeLayer("no_morton", std::move(features));

    EncoderConfig config;
    config.enableMortonEncoding = false;
    auto tile = encodeDecode({layer}, config);
    const auto* decoded = tile.getLayer("no_morton");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures().size(), 200u);
}

TEST(Encode, FastPforEncodeDisabled) {
    std::vector<Encoder::Feature> features;
    features.reserve(50);
    for (int i = 0; i < 50; ++i) {
        features.push_back(makePointFeature(i, {.x = i * 10, .y = i * 10}, {{"idx", std::int32_t{i}}}));
    }

    EncoderConfig config;
    config.useFastPfor = false;
    auto tile = encodeDecode({makeLayer("no_pfor", std::move(features))}, config);
    const auto* decoded = tile.getLayer("no_pfor");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures().size(), 50u);
}

TEST(Encode, FsstDisabledForStrings) {
    std::vector<Encoder::Feature> features;
    features.reserve(200);
    for (int i = 0; i < 200; ++i) {
        features.push_back(makePointFeature(i, {.x = i, .y = i}, {{"road", std::string("residential")}}));
    }

    EncoderConfig config;
    config.useFsst = false;
    auto tile = encodeDecode({makeLayer("no_fsst", std::move(features))}, config);
    const auto* decoded = tile.getLayer("no_fsst");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures().size(), 200u);
}

TEST(Encode, StructColumnAllChildrenAbsent) {
    std::vector<Encoder::Feature> features;
    for (int i = 0; i < 10; ++i) {
        Encoder::Feature f;
        f.id = i;
        f.geometry.type = metadata::tileset::GeometryType::POINT;
        f.geometry.coordinates = {{.x = i * 100, .y = i * 100}};

        if (i < 5) {
            Encoder::StructValue names;
            names["en"] = "Name " + std::to_string(i);
            f.properties["name"] = std::move(names);
        }
        features.push_back(std::move(f));
    }
    auto layer = makeLayer("sparse_struct", std::move(features));

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("sparse_struct");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 10u);
}

TEST(EncodeMetadata, MortonStreamMetadataRoundtrip) {
    using namespace metadata::stream;

    const MortonEncodedStreamMetadata original(PhysicalStreamType::DATA,
                                               LogicalStreamType{DictionaryType::MORTON},
                                               LogicalLevelTechnique::MORTON,
                                               LogicalLevelTechnique::DELTA,
                                               PhysicalLevelTechnique::VARINT,
                                               100,
                                               200,
                                               13,
                                               0);

    auto encoded = original.encode();
    BufferStream stream({reinterpret_cast<const char*>(encoded.data()), encoded.size()});
    auto decoded = StreamMetadata::decode(stream);

    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getMetadataType(), LogicalLevelTechnique::MORTON);
    auto* morton = dynamic_cast<MortonEncodedStreamMetadata*>(decoded.get());
    ASSERT_TRUE(morton);
    EXPECT_EQ(morton->getNumBits(), 13);
    EXPECT_EQ(morton->getCoordinateShift(), 0);
}

TEST(Encode, MultiLineStringInPolygonLayer) {
    Encoder::Layer layer;
    layer.name = "mixed_line_poly";
    layer.extent = 4096;

    Encoder::Feature poly;
    poly.id = 1;
    poly.geometry.type = metadata::tileset::GeometryType::POLYGON;
    poly.geometry.coordinates = {{.x = 0, .y = 0}, {.x = 100, .y = 0}, {.x = 100, .y = 100}, {.x = 0, .y = 100}};
    poly.geometry.ringSizes = {4};
    layer.features.push_back(std::move(poly));

    Encoder::Feature mls;
    mls.id = 2;
    mls.geometry.type = metadata::tileset::GeometryType::MULTILINESTRING;
    mls.geometry.parts = {
        {{.x = 200, .y = 200}, {.x = 300, .y = 300}},
        {{.x = 400, .y = 400}, {.x = 500, .y = 500}},
    };
    layer.features.push_back(std::move(mls));

    EncoderConfig config;
    config.sortFeatures = false;
    auto tile = encodeDecode({layer}, config);
    const auto* decoded = tile.getLayer("mixed_line_poly");
    ASSERT_TRUE(decoded);
    ASSERT_EQ(decoded->getFeatures().size(), 2u);
}

TEST(Encode, FeatureSortingDisabled) {
    std::vector<Encoder::Feature> features;
    features.push_back(makePointFeature(1, {.x = 3000, .y = 3000}));
    features.push_back(makePointFeature(2, {.x = 100, .y = 100}));
    features.push_back(makePointFeature(3, {.x = 2000, .y = 500}));

    EncoderConfig config;
    config.sortFeatures = false;
    auto tile = encodeDecode({makeLayer("nosort", std::move(features))}, config);
    const auto* decoded = tile.getLayer("nosort");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getFeatures()[0].getID(), 1u);
    EXPECT_EQ(decoded->getFeatures()[1].getID(), 2u);
    EXPECT_EQ(decoded->getFeatures()[2].getID(), 3u);
}

TEST(Encode, StringPropertyFromNonStringType) {
    auto layer = makeLayer("coerced",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", true}}),
                               makePointFeature(2, {.x = 30, .y = 40}, {{"val", std::string("text")}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("coerced");
    ASSERT_TRUE(decoded);
    EXPECT_EQ(decoded->getProperties().at("val").getType(), metadata::tileset::ScalarType::STRING);
}

TEST(Encode, Uint32PropertyColumn) {
    std::vector<Encoder::Feature> features;
    features.reserve(20);
    for (int i = 0; i < 20; ++i) {
        features.push_back(
            makePointFeature(i, {.x = i * 100, .y = i * 100}, {{"val", static_cast<std::uint32_t>(3000000000u + i)}}));
    }

    EncoderConfig config;
    config.sortFeatures = false;
    auto layer = makeLayer("u32col", std::move(features));
    auto tile = encodeDecode({layer}, config);
    const auto* decoded = tile.getLayer("u32col");
    ASSERT_TRUE(decoded);
    for (int i = 0; i < 20; ++i) {
        EXPECT_EQ(unwrapProperty<std::uint32_t>(*decoded->getProperties().at("val").getProperty(i)), 3000000000u + i);
    }
}

TEST(Encode, NullableDoubleProperty) {
    auto layer = makeLayer("nullable_dbl",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", std::numbers::pi}}),
                               makePointFeature(2, {.x = 30, .y = 40}),
                               makePointFeature(3, {.x = 50, .y = 60}, {{"val", std::numbers::e}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("nullable_dbl");
    ASSERT_TRUE(decoded);
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(0).has_value());
    EXPECT_FALSE(decoded->getProperties().at("val").getProperty(1).has_value());
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(2).has_value());
}

TEST(Encode, NullableFloatProperty) {
    auto layer = makeLayer("nullable_flt",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", 1.5f}}),
                               makePointFeature(2, {.x = 30, .y = 40}),
                               makePointFeature(3, {.x = 50, .y = 60}, {{"val", 2.5f}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("nullable_flt");
    ASSERT_TRUE(decoded);
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(0).has_value());
    EXPECT_FALSE(decoded->getProperties().at("val").getProperty(1).has_value());
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(2).has_value());
}

TEST(Encode, NullableStringProperty) {
    auto layer = makeLayer("nullable_str",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", std::string("hello")}}),
                               makePointFeature(2, {.x = 30, .y = 40}),
                               makePointFeature(3, {.x = 50, .y = 60}, {{"val", std::string("world")}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("nullable_str");
    ASSERT_TRUE(decoded);
    auto v0 = decoded->getProperties().at("val").getProperty(0);
    auto v1 = decoded->getProperties().at("val").getProperty(1);
    auto v2 = decoded->getProperties().at("val").getProperty(2);
    EXPECT_TRUE(v0.has_value());
    EXPECT_FALSE(v1.has_value());
    EXPECT_TRUE(v2.has_value());
    EXPECT_EQ(std::get<std::string_view>(*v0), "hello");
    EXPECT_EQ(std::get<std::string_view>(*v2), "world");
}

TEST(Encode, NullableBoolProperty) {
    auto layer = makeLayer("nullable_bool",
                           {
                               makePointFeature(1, {.x = 10, .y = 20}, {{"val", true}}),
                               makePointFeature(2, {.x = 30, .y = 40}),
                               makePointFeature(3, {.x = 50, .y = 60}, {{"val", false}}),
                           });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("nullable_bool");
    ASSERT_TRUE(decoded);
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(0).has_value());
    EXPECT_FALSE(decoded->getProperties().at("val").getProperty(1).has_value());
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(2).has_value());
}

TEST(Encode, NullableUint64Property) {
    auto layer = makeLayer(
        "nullable_u64",
        {
            makePointFeature(1, {.x = 10, .y = 20}, {{"val", static_cast<std::uint64_t>(12345678901234ULL)}}),
            makePointFeature(2, {.x = 30, .y = 40}),
            makePointFeature(3, {.x = 50, .y = 60}, {{"val", static_cast<std::uint64_t>(98765432109876ULL)}}),
        });

    auto tile = encodeDecode({layer});
    const auto* decoded = tile.getLayer("nullable_u64");
    ASSERT_TRUE(decoded);
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(0).has_value());
    EXPECT_FALSE(decoded->getProperties().at("val").getProperty(1).has_value());
    EXPECT_TRUE(decoded->getProperties().at("val").getProperty(2).has_value());
}

} // namespace
