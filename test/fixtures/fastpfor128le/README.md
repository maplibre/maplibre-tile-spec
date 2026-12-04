# FastPFOR v2 synthetic cases

Payloads of the v2 [FastPFOR](https://maplibre.org/maplibre-tile-spec/encodings/#fastpfor) codec (128-value blocks, little-endian words), one for each branch of the decoder and of the encoder's choice of width.
`rust/mlt-synthetics/src/fastpfor.rs` writes them from `rust/mlt-core`, and every implementation must decode, reject and encode them exactly as mlt-core does.
Do not edit them by hand: run `just rust::generate-synthetic-mlts`. CI fails when they no longer match mlt-core.

- `<name>.bin`: the payload.
- `<name>.json`: `num_values`, the value count the payload is read for, and then either
  - `values`, what mlt-core decodes it to, or
  - `error`, mlt-core's reason for rejecting it. Implementations must reject it too; the reason itself may differ.

  `"encoded": true` marks payloads the encoder wrote from `values`, which an encoder must reproduce byte for byte.

mlt-core and the spec differ in places, and these cases follow mlt-core:

- Blocks and exception arrays are packed in sequential groups of 32 values, not interleaved groups of 128.
- A tail value ends at its fifth byte whether or not bit 7 is set (`tail_fifth_byte_without_end_bit`).
- `meta_offset` is not checked against the packed blocks (`metadata_inside_a_width_0_block`).
