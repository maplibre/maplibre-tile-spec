package org.maplibre.mlt.converter;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.LinearRing;
import org.locationtech.jts.geom.Polygon;
import org.maplibre.mlt.data.Feature;
import org.maplibre.mlt.data.Layer;
import org.maplibre.mlt.data.LayerSource;
import org.maplibre.mlt.data.MLTFeature;
import org.maplibre.mlt.data.MVTFeature;
import org.maplibre.mlt.data.MapboxVectorTile;
import org.maplibre.mlt.decoder.MltDecoder;
import org.maplibre.mlt.json.Json;
import org.maplibre.mlt.metadata.tileset.MltMetadata;

class MltConverterTest {
  @Test
  void coerceValuesToString() {
    var metadata =
        MltConverter.createTilesetMetadata(
            createTileWithMixedTypes(),
            new ColumnMappingConfig(),
            true,
            ConversionConfig.TypeMismatchPolicy.COERCE);
    var column =
        metadata.featureTables.stream()
            .flatMap(it -> it.columns().stream())
            .filter(it -> "key".equals(it.getName()))
            .findFirst()
            .get();
    assertEquals(MltMetadata.ScalarType.STRING, column.field().type().scalarType().physicalType());
  }

  @Test
  void elideValues() {
    var metadata =
        MltConverter.createTilesetMetadata(
            createTileWithMixedTypes(),
            new ColumnMappingConfig(),
            true,
            ConversionConfig.TypeMismatchPolicy.ELIDE);
    var column =
        metadata.featureTables.stream()
            .flatMap(it -> it.columns().stream())
            .filter(it -> "key".equals(it.getName()))
            .findFirst()
            .get();
    assertEquals(MltMetadata.ScalarType.DOUBLE, column.field().type().scalarType().physicalType());
  }

  @Test
  void failOnMismatchedValues() {
    assertThrows(
        RuntimeException.class,
        () -> {
          MltConverter.createTilesetMetadata(
              createTileWithMixedTypes(), new ColumnMappingConfig(), true);
        });
  }

  private static MapboxVectorTile createTileWithMixedTypes() {
    return new MapboxVectorTile(
        List.of(
            new Layer(
                "layer",
                List.of(
                    MVTFeature.builder()
                        .index(0)
                        .id(1)
                        .geometry(emptyGeometry)
                        .properties(Map.of("key", 1.2))
                        .build(),
                    MVTFeature.builder()
                        .index(1)
                        .id(2)
                        .geometry(emptyGeometry)
                        .properties(Map.of("key", "2"))
                        .build(),
                    MVTFeature.builder()
                        .index(2)
                        .id(3)
                        .geometry(emptyGeometry)
                        .properties(Map.of("key", 1))
                        .build()),
                4096)));
  }

  @Test
  void generateMetadataJSON() {
    final var metadata = new MltMetadata.TileSetMetadata();

    metadata.name = "test";
    metadata.description = "A test tileset";
    metadata.attribution = "MapLibre";
    metadata.bounds = List.of(-180.0, -85.0511287798066, 180.0, 85.0511287798066);
    metadata.center = List.of(0.0, 0.0);
    metadata.minZoom = Optional.of(0);
    metadata.maxZoom = Optional.of(14);
    metadata.featureTables = List.of();

    MltConverter.createTilesetMetadataJSON(metadata);
  }

  /// v1 has no type for maps or lists, so the encoder must not write them under any tag
  @Test
  void rejectsNestedPropertyValues() {
    for (final Object nested : List.of(Map.of("k1", 1), List.of(1, 2))) {
      final var tile =
          new MapboxVectorTile(
              List.of(
                  new Layer(
                      "layer",
                      List.of(
                          MVTFeature.builder()
                              .index(0)
                              .geometry(emptyGeometry)
                              .properties(Map.of("meta", nested))
                              .build()),
                      4096)));
      assertThrows(
          IllegalArgumentException.class,
          () -> MltConverter.createTilesetMetadata(tile, new ColumnMappingConfig(), false));
      assertThrows(
          IllegalArgumentException.class,
          () -> MLTFeature.builder().rawProperties(Map.of("meta", nested)));
    }
  }

  /// The decoder only reads v1, so it must skip a v2 frame rather than read it as v1
  @Test
  void decoderSkipsV2Frames() throws IOException {
    final var tile =
        new MapboxVectorTile(
            List.of(
                new Layer(
                    "layer",
                    List.of(
                        MVTFeature.builder()
                            .index(0)
                            .geometry(factory.createPoint(new Coordinate(1, 2)))
                            .build()),
                    4096)));
    final var v1 = encode(tile, ConversionConfig.builder().includeIds(false).build());
    // Size 3 covers the 0x02 tag and two body bytes that are no valid v1 layer
    final var v2Frame = new byte[] {3, 0x02, (byte) 0xFF, (byte) 0xFF};
    final var both = new byte[v2Frame.length + v1.length];
    System.arraycopy(v2Frame, 0, both, 0, v2Frame.length);
    System.arraycopy(v1, 0, both, v2Frame.length, v1.length);

    final var decoded = MltDecoder.decodeMlTile(both);
    assertEquals(1, decoded.getLayerStream().count());
    assertEquals(Json.toJson(MltDecoder.decodeMlTile(v1), false), Json.toJson(decoded, false));
  }

  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void windsPolygonRingsAsMvt(boolean tessellate) throws IOException {
    // Exterior with a negative and hole with a positive area, both against MVT
    final var polygon =
        factory.createPolygon(
            factory.createLinearRing(coordinates(0, 0, 0, 10, 10, 10, 10, 0, 0, 0)),
            new LinearRing[] {factory.createLinearRing(coordinates(2, 2, 8, 2, 8, 8, 2, 8, 2, 2))});
    final var tile =
        new MapboxVectorTile(
            List.of(
                new Layer(
                    "layer",
                    List.of(MVTFeature.builder().index(0).geometry(polygon).build()),
                    4096)));
    final var metadata = MltConverter.createTilesetMetadata(tile, new ColumnMappingConfig(), false);
    final var config =
        ConversionConfig.builder()
            .includeIds(false)
            .preTessellatePolygons(tessellate)
            .outlineFeatureTableNames(tessellate ? List.of("ALL") : List.of())
            .build();

    final var decoded = MltDecoder.decodeMlTile(MltConverter.encode(tile, metadata, config, null));
    final var wound =
        (Polygon)
            decoded.getLayerStream().findFirst().orElseThrow().features().getFirst().getGeometry();

    // Each reversed ring keeps its first vertex
    assertArrayEquals(
        coordinates(0, 0, 10, 0, 10, 10, 0, 10, 0, 0), wound.getExteriorRing().getCoordinates());
    assertArrayEquals(
        coordinates(2, 2, 2, 8, 8, 8, 8, 2, 2, 2), wound.getInteriorRingN(0).getCoordinates());
  }

  @Test
  void elidedValuesKeepTheirFeaturePositions() throws IOException {
    final var values = List.<Object>of("a", 2, "b");
    final var features =
        IntStream.range(0, values.size())
            .<Feature>mapToObj(i ->
                MVTFeature.builder()
                    .index(i)
                    .geometry(factory.createPoint(new Coordinate(i, i)))
                    .properties(Map.of("key", values.get(i)))
                    .build())
            .toList();
    final var tile = new MapboxVectorTile(List.of(new Layer("layer", features, 4096)));
    final var policy = ConversionConfig.TypeMismatchPolicy.ELIDE;
    final var metadata =
        MltConverter.createTilesetMetadata(tile, new ColumnMappingConfig(), false, policy);
    final var config =
        ConversionConfig.builder().includeIds(false).typeMismatchPolicy(policy).build();

    final var decoded = MltDecoder.decodeMlTile(MltConverter.encode(tile, metadata, config, null));
    final var decodedValues =
        decoded.getLayerStream().findFirst().orElseThrow().features().stream()
            .map(f -> f.findProperty("key").map(p -> p.getValue(f.getIndex())).orElse(null))
            .toList();
    assertEquals(Arrays.asList("a", null, "b"), decodedValues);
  }

  @Test
  void reencodedDecodedTileKeepsMissingValues() throws IOException {
    final var values = Arrays.asList("a", null, "b", "c");
    final var features =
        IntStream.range(0, values.size())
            .<Feature>mapToObj(i ->
                MVTFeature.builder()
                    .index(i)
                    .geometry(factory.createPoint(new Coordinate(i, i)))
                    .properties(values.get(i) == null ? Map.of() : Map.of("key", values.get(i)))
                    .build())
            .toList();
    final var tile = new MapboxVectorTile(List.of(new Layer("layer", features, 4096)));
    final var config = ConversionConfig.builder().includeIds(false).build();

    final var decoded = MltDecoder.decodeMlTile(encode(tile, config));
    final var reencoded = MltDecoder.decodeMlTile(encode(decoded, config));
    final var decodedValues =
        reencoded.getLayerStream().findFirst().orElseThrow().features().stream()
            .map(f -> f.findProperty("key").map(p -> p.getValue(f.getIndex())).orElse(null))
            .toList();
    assertEquals(values, decodedValues);
  }

  private static byte[] encode(LayerSource tile, ConversionConfig config) throws IOException {
    final var metadata = MltConverter.createTilesetMetadata(tile, new ColumnMappingConfig(), false);
    return MltConverter.encode(tile, metadata, config, null);
  }

  private static Coordinate[] coordinates(int... xy) {
    final var coordinates = new Coordinate[xy.length / 2];
    for (var i = 0; i < coordinates.length; i++) {
      coordinates[i] = new Coordinate(xy[2 * i], xy[2 * i + 1]);
    }
    return coordinates;
  }

  private static final GeometryFactory factory = new GeometryFactory();
  private static final Geometry emptyGeometry = factory.createEmpty(2);
}
