# FastPFOR v1 synthetic cases

Payloads of the v1 [FastPFOR](https://maplibre.org/maplibre-tile-spec/encodings/#fastpfor) codec (256-value blocks, big-endian words), one for each branch of the decoder and of the encoder's choice of width.
`rust/mlt-synthetics/src/fastpfor.rs` writes them from `rust/mlt-core`, and every implementation must decode, reject and encode them exactly as mlt-core does.
Do not edit them by hand: run `just rust::generate-synthetic-mlts`. CI fails when they no longer match mlt-core.

- `<name>.bin`: the payload.
- `<name>.json`: `num_values`, the value count the payload is read for, and then either
  - `values`, what mlt-core decodes it to, or
  - `error`, mlt-core's reason for rejecting it. Implementations must reject it too; the reason itself may differ.

  `"encoded": true` marks payloads the encoder wrote from `values`, which an encoder must reproduce byte for byte.

Metadata bytes and tail bytes are read from each word after it is read big-endian, lowest byte first.
`cpp_vector1` to `cpp_vector4` are the vectors in `cpp/`, from the C++ FastPFOR tests: mlt-core decodes and encodes them as C++ does.

mlt-core and the spec differ in places, and these cases follow mlt-core:

- A tail value ends at its fifth byte whether or not bit 7 is set (`tail_fifth_byte_without_end_bit`).
- The metadata starts at `meta_offset` wherever the packed blocks end: after a gap (`packed_blocks_end_before_the_metadata`), inside a width-0 block (`metadata_inside_a_width_0_block`), or under a block that reads on over it (`packed_block_runs_over_the_metadata`). A `meta_offset` of 0 is allowed (`meta_offset_0`).
- Blocks read their metadata up to the end of the payload, not of the metadata size (`metadata_read_past_its_size`).
