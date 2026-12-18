package org.maplibre.mlt.decoder;

import com.google.common.io.CountingInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.SequencedCollection;
import java.util.stream.Collectors;
import me.lemire.integercompression.IntWrapper;
import org.apache.commons.lang3.tuple.Pair;
import org.locationtech.jts.geom.Geometry;
import org.maplibre.mlt.converter.encodings.MltTypeMap;
import org.maplibre.mlt.data.Feature;
import org.maplibre.mlt.data.IndexedProperty;
import org.maplibre.mlt.data.Layer;
import org.maplibre.mlt.data.MLTFeature;
import org.maplibre.mlt.data.MapLibreTile;
import org.maplibre.mlt.data.Property;
import org.maplibre.mlt.metadata.stream.StreamMetadataDecoder;
import org.maplibre.mlt.metadata.tileset.MltMetadata;

public class MltDecoder {

  private MltDecoder() {}

  private static Layer parseBasicMVTEquivalent(int layerSize, InputStream stream, int tag)
      throws IOException {
    try (var countStream = new CountingInputStream(stream)) {
      final var metadataExtent = parseEmbeddedMetadata(countStream);
      final var metadata = metadataExtent.getLeft();
      final var tileExtent = metadataExtent.getRight();
      final var bodySize = layerSize - countStream.getCount();
      return decodeMltLayer(countStream.readNBytes((int) bodySize), metadata, tileExtent, tag);
    }
  }

  /** Decode an MLT tile with embedded metadata * */
  public static MapLibreTile decodeMlTile(byte[] tileData) throws IOException {
    final var layers = new ArrayList<Layer>();
    try (final var stream = new ByteArrayInputStream(tileData)) {
      while (stream.available() > 0) {
        final var length = DecodingUtils.decodeVarint(stream);
        final var result = DecodingUtils.decodeVarintWithLength(stream);
        final var tag = result.getLeft();
        final var bodySize = length - result.getRight();
        if (tag == MltTypeMap.Tag0x01.TAG) {
          final var layer = parseBasicMVTEquivalent(bodySize, stream, tag);
          if (layer != null) {
            layers.add(layer);
          }
        } else {
          // Skip frames of any other format, including v2 (tag 0x02), which this decoder can't read
          stream.skipNBytes(length - result.getRight());
        }
      }
    }
    return new MapLibreTile(layers);
  }

  /** Decodes an MLT tile in a similar in-memory representation then MVT is using */
  public static Layer decodeMltLayer(
      byte[] tile, MltMetadata.FeatureTable layerMetadata, int tileExtent, int tag)
      throws IOException {
    final var offset = new IntWrapper(0);
    List<Long> ids = null;
    Geometry[] geometries = null;
    final var properties = new ArrayList<Map<String, Property>>();
    for (var columnMetadata : layerMetadata.columns()) {
      final var columnName = columnMetadata.getName();
      final var hasStreamCount = MltTypeMap.Tag0x01.hasStreamCount(columnMetadata);
      final var numStreams = hasStreamCount ? DecodingUtils.decodeVarints(tile, offset, 1)[0] : 0;
      // TODO: add decoding of vector type to be compliant with the spec
      // TODO: compare based on ids
      if (MltTypeMap.Tag0x01.isID(columnMetadata)) {
        BitSet presentStream = null;
        int presentStreamSize = 0;
        if (columnMetadata.isNullable()) {
          final var presentStreamMetadata = StreamMetadataDecoder.decode(tile, offset);
          presentStream =
              DecodingUtils.decodeBooleanRle(
                  tile,
                  presentStreamMetadata.numValues(),
                  presentStreamMetadata.byteLength(),
                  offset);
          presentStreamSize = presentStreamMetadata.numValues();
        }

        final var idDataStreamMetadata = StreamMetadataDecoder.decode(tile, offset);
        List<Long> denseIds;
        if (columnMetadata.field().type().scalarType().hasLongId()) {
          denseIds = IntegerDecoder.decodeLongStream(tile, offset, idDataStreamMetadata, false);
        } else {
          denseIds =
              IntegerDecoder.decodeIntStream(tile, offset, idDataStreamMetadata, false).stream()
                  .mapToLong(Integer::toUnsignedLong)
                  .boxed()
                  .collect(Collectors.toList());
        }

        if (presentStream != null) {
          // Expand the dense (non-null only) ID list into a sparse list with nulls
          ids = new ArrayList<>(presentStreamSize);
          int denseIdx = 0;
          for (int i = 0; i < presentStreamSize; i++) {
            if (presentStream.get(i)) {
              ids.add(denseIds.get(denseIdx++));
            } else {
              ids.add(null);
            }
          }
        } else {
          ids = denseIds;
        }
      } else if (MltTypeMap.Tag0x01.isGeometry(columnMetadata)) {
        assert hasStreamCount;
        final var geometryColumn = GeometryDecoder.decodeGeometryColumn(tile, numStreams, offset);
        geometries = GeometryDecoder.decodeGeometry(geometryColumn);
      } else {
        final var propertyColumn =
            PropertyDecoder.decodePropertyColumn(tile, offset, columnMetadata, numStreams);
        if (propertyColumn instanceof HashMap<?, ?>) {
          @SuppressWarnings("unchecked")
          var p = ((Map<String, Object>) propertyColumn);
          for (var a : p.entrySet()) {
            final var key = a.getKey();
            if (a.getValue() instanceof ArrayList<?>) {
              @SuppressWarnings("unchecked")
              final var list = (ArrayList<Object>) a.getValue();
              sizeList(properties, list);
              final var prop = new IndexedProperty(columnMetadata.field().type(), key, list);
              for (int i = 0; i < list.size(); i++) {
                properties.get(i).merge(key, prop, MltDecoder::mergeFail);
              }
            }
          }
        } else if (propertyColumn instanceof SequencedCollection<?>) {
          @SuppressWarnings("unchecked")
          final var list = (SequencedCollection<Object>) propertyColumn;
          sizeList(properties, list);
          final var prop = new IndexedProperty(columnMetadata.field().type(), columnName, list);
          for (int i = 0; i < list.size(); i++) {
            properties.get(i).merge(columnName, prop, MltDecoder::mergeFail);
          }
        } else {
          throw new RuntimeException("Unexpected property result");
        }
      }
    }

    return (geometries != null)
        ? convertToLayer(ids, geometries, properties, layerMetadata, tileExtent)
        : null;
  }

  private static void sizeList(
      ArrayList<Map<String, Property>> properties, SequencedCollection<Object> list) {
    if (properties.isEmpty()) {
      for (int i = 0; i < list.size(); i++) {
        properties.add(new HashMap<>());
      }
    } else if (properties.size() != list.size()) {
      throw new RuntimeException("Feature count mismatch");
    }
  }

  private static Layer convertToLayer(
      List<Long> ids,
      Geometry[] geometries,
      ArrayList<Map<String, Property>> properties,
      MltMetadata.FeatureTable metadata,
      int tileExtent) {
    if (ids != null && geometries.length != ids.size()) {
      System.out.println(
          "Warning, in convertToLayer the size of ids("
              + ids.size()
              + "), geometries("
              + geometries.length
              + "), are not equal for layer: "
              + metadata.name());
    }
    final var features = new ArrayList<Feature>(geometries.length);
    final var builder = MLTFeature.builder();
    for (var j = 0; j < geometries.length; j++) {
      features.add(
          builder
              .index(j)
              .id((ids != null) ? ids.get(j) : null)
              .geometry(geometries[j])
              .properties(properties.isEmpty() ? Map.of() : properties.get(j))
              .build());
    }

    return new Layer(metadata.name(), features, tileExtent);
  }

  private static Property mergeFail(Property a, Property ignored) {
    throw new RuntimeException("Duplicate property key: " + a.getName());
  }

  private static MltMetadata.Column decodeColumn(InputStream stream) throws IOException {
    final var typeCode = DecodingUtils.decodeVarint(stream);
    var type = MltTypeMap.Tag0x01.decodeColumnType(typeCode);

    String name = null;
    if (MltTypeMap.Tag0x01.columnTypeHasName(typeCode)) {
      name = DecodingUtils.decodeString(stream);
    }

    ArrayList<MltMetadata.Field> children = null;
    if (MltTypeMap.Tag0x01.columnTypeHasChildren(typeCode)) {
      final var childCount = DecodingUtils.decodeVarint(stream);
      if (childCount > 0) {
        children = new ArrayList<>(childCount);
        for (var i = 0; i < childCount; ++i) {
          children.add(decodeColumn(stream).field());
        }
      }
      type =
          new MltMetadata.FieldType(
              new MltMetadata.ComplexField(type.complexType().physicalType(), children),
              type.isNullable());
    }

    return new MltMetadata.Column(new MltMetadata.Field(type, name));
  }

  public static Pair<MltMetadata.FeatureTable, Integer> parseEmbeddedMetadata(InputStream stream)
      throws IOException {
    final var table = new MltMetadata.FeatureTable(DecodingUtils.decodeString(stream));
    final var extent = DecodingUtils.decodeVarint(stream);

    final var columnCount = DecodingUtils.decodeVarint(stream);
    for (int i = 0; i < columnCount; ++i) {
      table.columns().add(decodeColumn(stream));
    }
    return Pair.of(table, extent);
  }
}
