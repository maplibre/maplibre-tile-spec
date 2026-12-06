# FastPFOR v1 test cases

Test cases for the v1 [FastPFOR](https://maplibre.org/maplibre-tile-spec/encodings/#fastpfor) codec: 256-value blocks in big-endian 32-bit words.
Each case is a payload plus what `rust/mlt-core` does with it.
Use them to check that your decoder accepts, rejects and decodes payloads as mlt-core does, and that your encoder writes the same bytes.
There is a case for each branch of the decoder and of the encoder's choice of bit width.

## Files

Each case is a pair of files with the same name:

| File | Contents |
|---|---|
| `<name>.bin` | The FastPFOR payload. |
| `<name>.json` | What mlt-core does with the payload, in the keys below. |

| Key | Present | Meaning |
|---|---|---|
| `num_values` | Always | The number of values to decode from the payload. |
| `values` | When mlt-core accepts the payload | The decoded values. |
| `error` | When mlt-core rejects the payload | mlt-core's error message. Your decoder must reject the payload too, but its message may differ. |
| `encoded` | When `true` | mlt-core's encoder wrote the payload from `values`. Your encoder must write the same bytes. |

`one_value.json` is an accepted case that an encoder must reproduce:

```json
{"encoded":true,"num_values":1,"values":[300]}
```

## Byte order

The payload is a sequence of big-endian 32-bit words.
Metadata bytes and tail bytes come from each word's value, least significant byte first, so they are not in file order.
For example, `one_value.bin` is `00000000 0000822c`: the second word is `0x0000822c`, and its tail bytes are `2c 82`, the variable-byte encoding of 300.

## C++ vectors

`cpp_vector1` to `cpp_vector4` are the four vectors from the C++ FastPFOR tests, stored in [`cpp/`](cpp/README.md).
mlt-core decodes and encodes them exactly as C++ does.

## Where these cases differ from the spec

The cases follow mlt-core, which accepts these payloads that the spec does not allow:

| Case | mlt-core accepts |
|---|---|
| `tail_fifth_byte_without_end_bit` | A tail value that ends at its fifth byte without bit 7 set. |
| `packed_blocks_end_before_the_metadata` | A gap between the packed blocks and `meta_offset`. The metadata starts at `meta_offset`. |
| `metadata_inside_a_width_0_block` | Metadata that lies inside the packed blocks. `meta_offset` is not checked against them. |
| `packed_block_runs_over_the_metadata` | A packed block that reads past `meta_offset` into the metadata. |
| `meta_offset_0` | A `meta_offset` of 0, which makes the offset word its own metadata size of 0. |
| `metadata_read_past_its_size` | Blocks that read metadata past the metadata size, up to the end of the payload. |

## Regenerating the cases

Do not edit the cases by hand.
`rust/mlt-synthetics/src/fastpfor.rs` writes them, except the files in `cpp/`.
After you change that file or mlt-core's FastPFOR codec, run:

```bash
just rust::generate-synthetic-mlts
```

CI runs `just rust::ci-test`, which regenerates the cases and fails if they differ from the committed files.
