# C++ FastPFOR test vectors

Four v1 FastPFOR payloads and their decoded values, taken from the C++ FastPFOR tests.
They tie the other implementations to the C++ codec.

## Origin

The vectors are the `compressed1` to `compressed4` and `uncompressed1` to `uncompressed4` arrays from `cpp/test/test_fastpfor.cpp`.
Commit 3370876f2 (#817) removed them from that file. To see them:

```bash
git show 3370876f2^:cpp/test/test_fastpfor.cpp
```

## Files

For each `N` from 1 to 4:

| File | Contents |
|---|---|
| `vectorN_encoded.bin` | The `compressedN` words as big-endian bytes, without the trailing zero words: the FastPFOR payload. |
| `vectorN_decoded.bin` | The `uncompressedN` words as big-endian bytes: the decoded values. Read them as signed 32-bit integers where the test does: `vector3` holds -100 to 99 in two's complement. |

## Where they are used

- `rust/mlt-synthetics/src/fastpfor.rs` embeds them with `include_bytes!`. It checks that mlt-core decodes and encodes them as C++ does, then writes them to the parent folder as the cases `cpp_vector1` to `cpp_vector4`. If you move these files, update those paths.
- `ts/src/codecs/fastpfor/fastPforCrossLanguage.spec.ts` reads them directly.

The generator does not write these files. Change them only if the C++ vectors change.
