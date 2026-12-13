import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeLayer02 } from "./layerDecoder.ts";
import { v2LayerBodies } from "./v2TestUtils.ts";

const MALFORMED_DIR = path.resolve(import.meta.dirname, "../../../test/malformed/0x02");

const REJECTED = new Set([
    "byte_length_past_end.mlt",
    "feature_count_above_i32_max.mlt",
    "feature_count_overflow.mlt",
    "frame_size_past_end.mlt",
    "geometry_layout_unassigned.mlt",
    "layer_body_truncated.mlt",
    "layer_ends_before_shared_presence_byte.mlt",
    "layer_name_empty.mlt",
    "layer_name_length_past_end.mlt",
    "layer_trailing_bytes.mlt",
    "m_values_on_points_layout.mlt",
    "m_values_on_tess_polygons_layout.mlt",
    "meshes_layout_with_other_uniform_type.mlt",
    "meshes_layout_with_types_stream.mlt",
    "plain_layout_vertices_not_predicted.mlt",
    "predicted_empty_payload.mlt",
    "predicted_escape_value_above_u32.mlt",
    "predicted_escape_width_above_32.mlt",
    "predicted_padding_bit_set.mlt",
    "predicted_parameter_byte_missing.mlt",
    "predicted_physical_nonzero.mlt",
    "predicted_run_alignment_padding_set.mlt",
    "shared_presence_bitmap_past_layer_end.mlt",
    "shared_presence_encoding_byte_reserved.mlt",
    "shared_presence_flag_without_fields.mlt",
    "shared_presence_rle_cut_by_layer_end.mlt",
    "shared_presence_rle_overrun.mlt",
    "uniform_mesh_outside_meshes_layout.mlt",
    "uniform_type_disagrees_with_layout.mlt",
    "vertex_extension_bit_1.mlt",
    "vertex_family_code_unassigned.mlt",
    "z_axis_reserved_bits.mlt",
]);

const KNOWN_ACCEPTED = new Set([
    "duplicate_layer_name.mlt",
    "frame_size_varint_overlong.mlt",
    "frame_size_varint_truncated.mlt",
    "frame_size_zero.mlt",
    "layer_name_invalid_utf8.mlt",
]);

function decode(file: string) {
    const tile = new Uint8Array(readFileSync(path.join(MALFORMED_DIR, file)));
    return v2LayerBodies(tile).map((body) => decodeLayer02(body));
}

describe("v2 malformed tiles", () => {
    const files = readdirSync(MALFORMED_DIR).filter((file) => file.endsWith(".mlt"));
    const unsupported = files.filter((file) => !REJECTED.has(file) && !KNOWN_ACCEPTED.has(file));

    it("lists only existing tiles", () => {
        expect([...REJECTED, ...KNOWN_ACCEPTED].filter((file) => !files.includes(file))).toEqual([]);
    });

    it.each([...REJECTED])("rejects %s", (file) => {
        expect(() => decode(file)).toThrowErrorMatchingSnapshot();
    });

    it.each([...KNOWN_ACCEPTED])("still accepts %s", (file) => {
        expect(() => decode(file)).not.toThrow();
    });

    it.each(unsupported)("reaches a part not supported yet before the defect of %s", (file) => {
        expect(() => decode(file)).toThrow("not supported yet");
    });
});
