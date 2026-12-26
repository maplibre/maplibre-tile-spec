---
description: Payload of every encoding a stream can name
---

<h1>Encoding Definitions</h1>

---

This page defines the payload of every encoding an MLT stream can name.
Which streams may use which encoding, how the choice is written in the stream header, and where each stream sits are the business of the [v1](specification/v1.md) and [v2](specification/v2.md) specifications.
Those pages define the headers.
This page defines what the bytes after the header mean.

!!! warning "Experimental encodings"
    Encodings marked <span class="experimental"></span> exist only in [MLT v2](specification/v2.md).
    Streams are referred to by their [MLT v2](specification/v2.md#string-columns) names throughout.

## Integer Words

Most of MLT is integers.
Lengths, offsets, ids, dictionary codes, geometry topology and the vertex buffer are all streams of integer words, and so are the scaled integers of a [framed, exception-free ALP](#alp) float column.

An integer stream is decoded in two steps.
The **physical** encoding turns the payload bytes into a sequence of unsigned words.
The **logical** encoding turns those words into the values.
A stream of `Int64`, `UInt64` or `LongId` values has 64-bit words, and so does a [framed, exception-free ALP](#alp) offset stream.
In v2, a stream of `Int8` or `UInt8` values has [8-bit words](specification/v2.md#8-bit-streams).
Every other integer stream has 32-bit words.

```
values = logical_decode(physical_decode(payload))
```

A difference is signed even when the values are not, so every delta is [zigzag](#zigzag)-encoded.
A plain or run-length-encoded value is ZigZag-encoded only on a stream of a signed type.
Run lengths, dictionary codes, lengths and offsets are never ZigZag-encoded.
Delta arithmetic wraps at the word width.

The steps each logical encoding takes:

--8<-- "diagrams/integer-decode.svg"

## Physical Encodings

### ZigZag {#zigzag}

Used wherever a signed value has to become an unsigned word.
It is not an encoding a stream names; the logical encodings below say where it applies.

The sign is moved to the least significant bit, so that small negative numbers become small positive numbers:

```
zigzag(n)   = (n << 1) ^ (n >> 31)        // arithmetic shift, 32-bit
unzigzag(u) = (u >> 1) ^ -(u & 1)         // logical shift
```

The shift is `7` for 8-bit values and `63` for 64-bit values.

=== "Mapping"

    --8<-- "diagrams/zigzag.svg"

=== "Values"

    | `n` | `zigzag(n)` |
    |----:|------------:|
    | `0` | `0` |
    | `-1` | `1` |
    | `1` | `2` |
    | `-2` | `3` |
    | `2` | `4` |

### None {#physical-none}

Each word is stored unchanged, little-endian, in 1, 4 or 8 bytes.

In v2 a stream whose logical encoding is also `None` may leave out `byte_length`, since the value count and the word width determine it.
See [byte length](specification/v2.md#byte-length).

### VarInt {#varint}

Each word is stored in 7-bit groups, least significant group first.
Bit 7 of each byte is set when another byte follows.
A 32-bit word takes 1 to 5 bytes and a 64-bit word 1 to 10.
8-bit words never use VarInt, because a varint is never shorter than the raw byte.
A varint MUST take the fewest bytes its value needs, so a decoder MUST reject one of two or more bytes whose last byte is `0x00`.

[View example](inspector/app/?fixture=0x02%2Fprops_u32_np.mlt&at=column%5B0%5D){target=_blank .inspector-example} - four `9000`s, two bytes each, the first byte of each with bit 7 set.

=== "Bits"

    --8<-- "diagrams/varint.svg"

=== "Values"

    ```
    300 = 0b0000_0001_0010_1100
        -> groups (LSB first): 0101100, 0000010
        -> bytes:              0xAC,    0x02
    ```

This is the unsigned varint of [Protocol Buffers](https://protobuf.dev/programming-guides/encoding/#varints) and the length prefix every MLT header uses.
Signed values go through [zigzag](#zigzag) first, where the logical encoding says so.

### Bit Packing <span class="experimental"></span> {#bit-packing}

Every word is stored in the same number of bits, the bit width of the largest value.

[View example](inspector/app/?fixture=0x02%2Fprops_str_dict_bp_np.mlt&at=codes){target=_blank .inspector-example} - dictionary codes `0` to `2`, each in two bits.

Bit packing stands in for the whole physical step: the words come straight out of the packed bits, and only [zigzag](#zigzag) on a signed stream is applied to them.

```
payload := [u8 width]                        1-32, or 1-8 for 8-bit words
           [u8 packed[ceil(count * width / 8)]]
```

Words are laid out LSB-first, end to end, so word `i` occupies bits `i * width` to `i * width + width - 1` of the byte run.
Bits past the last word in the final byte are padding.
Encoders write them as `0` and decoders MUST ignore them.
`width` MUST be `1` to `32`, and `1` to `8` on a stream of 8-bit words.
An empty or all-zero stream has `width = 1`.
A payload whose length is not exactly `1 + ceil(count * width / 8)` MUST be rejected.

=== "Bits"

    --8<-- "diagrams/bit-packing.svg"

=== "Values"

    ```
    values: [5, 1, 7, 0]           width = 3
    bits:   101 001 111 000        value 0 = bits 0-2, value 1 = bits 3-5, ...
    bytes:  0b11_001_101 = 0xCD    bits 0-7:  5, 1, and the low 2 bits of 7
            0b0000_00_01 = 0x01    bits 8-15: the high bit of 7, 0, padding
    payload: 03 CD 01
    ```

Bit packing beats varint when the values are of similar magnitude, since varint spends at least 8 bits per value.
One large value raises the width for every value.
An encoder SHOULD compare the stored size of both.

### FastPFOR {#fastpfor}

A block codec that stores each block of words at the bit width most of them need, and patches the few words that need more from separate exception arrays.
Unlike [bit packing](#bit-packing), it is not sensitive to a handful of outliers.
It is described by [Lemire and Boytsov, *Decoding billions of integers per second through vectorization*](https://arxiv.org/pdf/1209.2137.pdf).

[View example](inspector/app/?fixture=0x02%2Fids_fpf.mlt&at=column%5B0%5D){target=_blank .inspector-example} - an id stream in the v2 `128le` variant.

v1 and v2 use different variants:

| | v1 | v2 |
|---|---|---|
| Block size | 256 values | 128 values |
| Packing | [Sequential](#fastpfor-packing), 32 values at a time | [Interleaved](#fastpfor-packing), 128 values at a time |
| Word byte order | big-endian | little-endian |
| Value width | 32 bits | 32 and 64 bits |

The payload consists of whole 32-bit words, whatever the width of the values:

```
payload := [u32 block_values]          values in whole blocks, a multiple of the block size
           [page; ceil(block_values / 65536)]
           [u8 tail[...]]              the remaining values, variable-byte encoded
```

`block_values` is the value count rounded down to a multiple of the block size.
The values after the last whole block, fewer than one block, are the [tail](#fastpfor-tail).
A stream of fewer values than one block has `block_values = 0`, no page, and only a tail.
A stream of zero values has an empty payload.
A payload whose length is not a multiple of 4 MUST be rejected.

--8<-- "diagrams/fastpfor-layout.svg"

#### Pages

A page holds up to `65536` values, which is `512` v2 blocks or `256` v1 blocks.
Every page but the last is full.
Exceptions are collected per page, so that the blocks of a page share one set of exception arrays.

```
page := [u32 meta_offset]              words from this word to meta_size, 1 + the packed words
        [packed block; blocks]         block size * width / 32 words each
        [u32 meta_size]                bytes of block metadata
        [u8 meta[meta_size]]           zero-padded to whole words
        [bitmap]                       1 word for u32 values, 2 words for u64, low word first
        [exception array; popcount(bitmap)]
```

The metadata is one entry per block, in block order:

```
block_meta := [u8 width]               0-32 for u32, 0-64 for u64
              [u8 exceptions]          fewer than the block size
              if exceptions > 0:
                [u8 max_width]         bit width of the widest value in the block
                [u8 position; exceptions]
```

`width` is the bit width the block is packed at.
A value that needs more is an **exception**: its low `width` bits stay in the block, and its high bits go to an exception array.
`position` is the index of the exception in the block, below the block size, and encoders write the positions in ascending order.
A v1 `position` byte cannot reach `256`.

An exception array can exist for each width `k` from `2` to the value width, and bit `k - 1` of the bitmap says whether it does.
Array `k` holds the high bits of every exception in the page with `max_width - width = k`, in block order and then position order.

```
exception_array := [u32 count]
                   [count values at k bits each]
```

In v2 the values of an array are packed in groups of 128 [interleaved](#fastpfor-packing), then the rest in groups of 32 [sequentially](#fastpfor-packing).
In v1 they are all packed in groups of 32 sequentially.
The last 32-value group is padded with zero values, and the words the padding alone would fill are not written, so the remainder takes `ceil(remainder * k / 32)` words.
Arrays follow in ascending `k`.

A block is decoded by unpacking its values at `width` bits, then patching its exceptions:

```
index = max_width - width
for each position p:
    index == 1:  value[p] |= 1 << width
    otherwise:   value[p] |= next value of array[index] << width
```

Arrays are split by `k` so that each packs at its exact width and no exception stores its own width.
An exception that is a single bit wider than the block has no array: its high part can only be `1`.
Every array has its own read position, which starts at its first value on each page.

A decoder MUST reject

- a `width` or `max_width` above the value width,
- a `max_width` that is not above `width` where there are exceptions,
- a `position` at or past the block size,
- an exception without a value left in its array,
- an array with more than `65536` values,
- packed words after the last block of a page, before its `meta_size`,
- and a payload that ends inside a page.

#### Packing {#fastpfor-packing}

=== "Interleaved"

    A **group** is 128 values packed at `width` bits into `4 * width` words, and a v2 block is one group.
    It is laid out for a 128-bit vector register: 4 lanes of `u32`, or 2 lanes of `u64`.

    Value `i` belongs to lane `i mod lanes` and row `i / lanes`.
    Each lane is packed on its own, LSB-first, at `width` bits per value: row `r` occupies bits `r * width` to `r * width + width - 1` of the lane's bits.
    A lane has `128 / lanes` rows of `width` bits, which is exactly `width` words of the lane's own width.
    The group stores word `w` of every lane as one 128-bit vector, for `w = 0` to `width - 1`:

    - for `u32`, lane `l` of vector `w` is the word at `4 * w + l`,
    - for `u64`, lane `l` of vector `w` is the pair of words at `4 * w + 2 * l` and `4 * w + 2 * l + 1`, low half first.

    A `width` of `0` takes no words, and every value is `0`.

    --8<-- "diagrams/fastpfor-interleave.svg"

    Because every lane has the same bit offsets, one shift, one mask and one OR move `lanes` values at once, and no value crosses lanes.
    A decoder without vector instructions loops over the lanes and reads the same bytes.

=== "Sequential"

    32 values at `k` bits each are one continuous LSB-first bit stream of `k` words: value `j` occupies bits `j * k` to `j * k + k - 1`, with bit `i` of the stream being bit `i mod 32` of word `i / 32`.
    v1 packs every block this way, 32 values at a time.
    v2 uses it only for the remainder of an exception array.
    A `u64` value of up to `64` bits crosses word boundaries like any other.

    --8<-- "diagrams/fastpfor-sequential.svg"

#### Tail {#fastpfor-tail}

The tail is variable-byte encoded, with no count and no header.
Each value is stored in 7-bit groups, least significant group first, and bit 7 of its **last** byte is set.
This is the reverse of [varint](#varint), where bit 7 marks a byte that is followed by another.

A `u32` takes 1 to 5 bytes, and the fifth carries the top 4 bits.
A `u64` takes 1 to 10.
The bytes are padded with `0x00` to a multiple of 4.
A padding byte has bit 7 clear, so it never ends a value, and a decoder discards the unfinished value at the end.
A decoder reads until the payload ends, and the number of values it read MUST be the stream's value count minus `block_values`.

#### Choosing the width

The width is the encoder's choice, and any width that decodes to the values is valid.
The reference encoder counts the values of a block by bit length and tries each `width` below the widest value's `max_width`.
With `e` values wider than `width` and a block size `B`, it costs

```
B * width + e * 8 + e * (max_width - width) + 8        bits
```

for the packed block, the position bytes, the exception bits and the `max_width` byte.
It picks the cheapest, and `max_width` itself when no smaller width beats `B * max_width`.
It never picks a `width` that makes every value an exception.

#### Example

Take 130 `u32` values, `i mod 8` for `i` from `0`, except `300` at `5`, `20` at `77`, `5` at `128` and `200` at `129`.
The first 128 fit in `3` bits except two, so `width = 3` and `max_width = 9`.
The last two are the tail.

--8<-- "diagrams/fastpfor-example.svg"

The same values as `u64` take 22 words, since the bitmap has two.

In v2 a stream of 64-bit words, such as the offsets of a [framed, exception-free ALP](#alp) column, uses the `u64` form.
v1 has no 64-bit FastPFOR, so a v1 stream of 64-bit words cannot use it.
A v2 stream of 8-bit words cannot use FastPFOR either, and uses [bit packing](#bit-packing) instead.

## Logical Encodings

The logical encoding is applied to the words the physical step produced.

### None {#logical-none}

The words are the values.
On a signed stream each word is [zigzag](#zigzag)-decoded.

### Delta {#delta}

Each word is the difference from the previous value.
The first value's predecessor is `0`.
Each difference is [zigzag](#zigzag)-encoded before it becomes a word, whatever the stream's type.

[View example](inspector/app/?fixture=0x02%2Fids_opt_delta.mlt&at=column%5B0%5D){target=_blank .inspector-example} - ids `100`, `101`, `105`, `106`, stored as the steps between them.

```
delta[0] = values[0] - 0
delta[i] = values[i] - values[i - 1]

decode: values[i] = values[i - 1] + delta[i]
```

Example:

```
values: [100, 105, 102]
deltas: [100, 5, -3]
words:  [200, 10, 5]           zigzag
```

Delta suits monotonic sequences such as ids and offsets, whose differences are small however large the values are.

### Delta2 <span class="experimental"></span> {#delta2}

Each word is the [delta](#delta) of the deltas.
Both predecessors start at `0`, so the first two words are
- `values[0]` and
- `values[1] - 2 * values[0]`.

Each second difference is [zigzag](#zigzag)-encoded, and the arithmetic wraps at the word width.

Encoding is:
```
delta[i]  = values[i] - values[i - 1]      values[-1] = 0
delta2[i] = delta[i] - delta[i - 1]        delta[-1] = 0
```

and decoding is:
```
delta[i] = delta[i - 1] + delta2[i]
values[i] = values[i - 1] + delta[i]
```

!!! example

    ```
    values: [10, 13, 16, 20]
    deltas: [10, 3, 3, 4]
    delta2: [10, -7, 0, 1]
    words:  [20, 13, 0, 2]         zigzag
    ```

Delta2 suits smooth sequences, such as a per-vertex elevation along a densely sampled line, whose steps change little from one to the next.

### RLE {#rle}

The values are stored as runs, each a `(run_length, value)` pair that expands to `run_length` copies of `value`.
On a signed stream `value` is [zigzag](#zigzag)-encoded.
Run lengths never are.

[View example](inspector/app/?fixture=0x02%2Fmvalues_rle.mlt&at=m_value%5B0%5D){target=_blank .inspector-example} - five `5`s and three `7`s, as two runs.

The two tile versions lay the runs out differently:

| | Payload | Run count |
|---|---|---|
| **v1** | All run lengths, then all values, physically encoded as one word sequence | `runs` varint in the stream header |
| **v2** | Interleaved `(run_length, value)` pairs as varints, no physical field. For 8-bit words, each `value` is one byte instead of a varint. | Not stored; read pairs until `byte_length` is exhausted |

For the input `[5, 5, 5, 3, 3, 3, 3]`:

=== "Runs"

    --8<-- "diagrams/rle.svg"

=== "Values"

    ```
    runs:   [3, 4]
    values: [5, 3]

    v1 words: [3, 4, 5, 3]         header: runs = 2, num_rle_values = 7
    v2 bytes: 03 05 04 03          header: 7 values from context
    ```

In both versions the decoded element count is known before the payload is read.
v1 stores it in the header as `num_rle_values`.
v2 takes it from the stream's value count.
Run lengths that do not sum to exactly that count MUST be rejected.
A v2 payload with an odd number of varints MUST be rejected.
A v2 payload of 8-bit words that ends after a `run_length`, without its `value` byte, MUST be rejected.

### Delta-RLE {#delta-rle}

[Delta](#delta) followed by [RLE](#rle).
The deltas are ZigZag-encoded, and those unsigned words are run-length encoded.
Decoding undoes both steps in reverse order: expand the runs, then undo ZigZag and prefix-sum.

[View example](inspector/app/?fixture=0x02%2Fids_delta_rle.mlt&at=column%5B0%5D){target=_blank .inspector-example} - four equal ids: one step of `103`, then a run of three `0`s.

=== "Runs"

    --8<-- "diagrams/delta-rle.svg"

=== "Values"

    ```
    values: [10, 11, 12, 13, 20, 20, 20]
    deltas: [10, 1, 1, 1, 7, 0, 0]
    words:  [20, 2, 2, 2, 14, 0, 0]          zigzag
    runs:   (1, 20) (3, 2) (1, 14) (2, 0)
    ```

Delta-RLE suits sequences with a constant step, such as `[1, 2, 3, ...]`, which become one run.

## Boolean Streams

Boolean columns and v1 `Present` streams hold one bit per value.

### Bitmap {#bitmap}

Bit `i % 8` of byte `i / 8` is value `i`, LSB-first.
The bitmap is `ceil(count / 8)` bytes.
Bits past `count` in the final byte are padding and MUST be ignored.

[View example](inspector/app/?fixture=0x02%2Fprop_i32_val_null.mlt&at=present){target=_blank .inspector-example} - a value, then a null: bits `1` and `0`.

=== "Bits"

    --8<-- "diagrams/bitmap.svg"

=== "Values"

    ```
    values: [1, 0, 1, 1, 0, 1]
    byte:   0b0010_1101 = 0x2D
    ```

### Boolean RLE {#boolean-rle}

The [bitmap](#bitmap) compressed with the byte-level run-length encoding of [ORC](https://orc.apache.org/specification/ORCv1/#byte-run-length-encoding).
v1 uses it for Present and boolean streams, and v2 for the `Bool` family's code `1`.
The payload is a sequence of runs, each a control byte followed by the bytes it describes.

[View example](inspector/app/?fixture=0x01%2Fids_opt.mlt&at=present){target=_blank .inspector-example} - five ids, one of them missing, as byte runs.

| Control byte `c` | Meaning |
|---|---|
| `0`-`127` | A repeated run: the next byte, `c + 3` times |
| `128`-`255` | A literal run: the next `256 - c` bytes as they are |

A repeated run is 3 to 130 bytes and a literal run 1 to 128.
The runs expand to exactly `ceil(count / 8)` bitmap bytes.
A payload that expands to more, or ends before that, MUST be rejected.

=== "Runs"

    --8<-- "diagrams/boolean-rle.svg"

=== "Values"

    ```
    bitmap:  FF FF FF FF FF 2D
    payload: 02 FF FF 2D
             02 FF          repeated run: 2 + 3 = 5 copies of FF
             FF 2D          literal run: 256 - 255 = 1 byte, 2D
    ```

The v1 stream header carries no `runs` or `num_rle_values` for a boolean stream.
Both follow from `num_values`.

v2 stores no length or run count either.

## Float Streams

### Plain Floats {#plain-floats}

IEEE 754 words, little-endian, 4 bytes for a `Float` and 8 for a `Double`.
This is the only float encoding v1 has.

[View example](inspector/app/?fixture=0x02%2Fprop_f64_max_np.mlt&at=column%5B0%5D){target=_blank .inspector-example} - raw IEEE 754 words.

### Framed, Exception-Free ALP <span class="experimental"></span> {#alp}

Framed, Exception-Free ALP (Adaptive Lossless floating-Point compression) stores a float column as integers, which are then [physically encoded](#physical-encodings) like any other integer stream.

[View example](inspector/app/?fixture=0x02%2Fprop_f32_alp_np.mlt&at=column%5B0%5D){target=_blank .inspector-example} - `-0.75` to `0.75`, stored as `-75` to `75` with `e = 2`.

Most floats in map data are decimals with few significant digits, such as `12.75` or `0.3`, and are exactly representable as a scaled integer.
Framed, Exception-Free ALP finds one decimal scale for the whole column and stores $i = \operatorname{round}(v \cdot 10^e / 10^f)$ per value.

$e$ is the decimal exponent the values were scaled by, $0 \le e \le 18$.
$f$ is the factor dividing out the trailing zeros $e$ introduced, $0 \le f \le e$.

The parameters are two values in the stream header:

| Parameter | Meaning |
|---|---|
| `scale` | One byte packing $e$ and $f$ as $\frac{e(e+1)}{2} + f$, from $0$ to $189$ |
| `base` | Frame of reference: the smallest scaled integer in the column, ZigZag varint |

`scale` numbers only the valid pairs, row by row.
A 4-bit nibble for each of $e$ and $f$ would be simpler but cannot hold $e = 18$.
Two 5-bit fields would not fit in a byte, while the $190$ valid pairs up to $(e, f) = (18, 18)$ do.
A `scale` above $189$ MUST be rejected.

To decode, $e$ is the largest integer with $\frac{e(e+1)}{2} \le \mathit{scale}$, and $f$ is what remains:

$$
e = \left\lfloor \frac{\sqrt{8 \cdot \mathit{scale} + 1} - 1}{2} \right\rfloor
\qquad
f = \mathit{scale} - \frac{e(e+1)}{2}
$$

The square root is exact enough in double precision for every valid `scale`.

--8<-- "diagrams/alp-scale.svg"

The payload holds unsigned offsets from `base`, so the smallest is `0` and every value is non-negative.
The offsets are an ordinary unsigned integer stream and carry their own physical encoding.
The stream's words are 64-bit.

**Decoding**: $i = \mathit{base} + \mathit{offset}$, in 64-bit integer arithmetic, then $v = i \cdot 10^f \cdot 10^{-e}$, with $10^{-e}$ the nearest double and not an exact division.

The sum MUST be formed as an integer before the conversion.
A column spanning $[-2, 2^{53} - 1]$ has an offset of $2^{53} + 1$, which a double cannot hold.

$e$ and $f$ are stored separately instead of as a single $10^{e - f}$.
Scaling up by $10^e$ and then down by $10^f$ rounds twice, and some values are only exactly representable with $f > 0$.

!!! important "Rounding"
    An encoder MUST decode every value back and compare bit patterns.
    If any value does not round-trip exactly, the encoder MUST use another encoding.

$e$ is at most $18$ so that $v \cdot 10^e$ fits in an `i64`.

!!! NOTE
    The reference Rust encoder currently emits only scaled integers with $|i| \le 2^{53} - 1$, where consecutive doubles are at most $1$ apart.
    Beyond that, floating-point scaling can land on a neighboring integer that still passes its own round-trip check.
    This is a limitation of that implementation, not of the format.

=== "Offsets"

    --8<-- "diagrams/alp.svg"

=== "Values"

    ```
    values:  [-0.75, 0.25, 1.5, -2.25]
    e = 2, f = 0:  i = [-75, 25, 150, -225]
    base = -225:   offsets = [150, 250, 375, 0]
    ```

The header stores `e = 2`, `f = 0` as the `scale` byte `03` and `base` as the ZigZag varint `c1 03`, and the payload stores the four offsets as varints.
See the [framed, exception-free ALP example](specification/v2.md#examples) on the v2 page for the whole layer.

## Strings {#strings}

String values, dictionary values and FSST symbol tables are byte blobs.
A blob's count is its `byte_length`, and a lengths stream beside it says where each value ends.
A present value that ends past its blob, once decompressed, MUST be rejected rather than read as absent.

A string column is stored with one of four encodings, which combine a blob with an optional dictionary:

| Encoding | Stores |
|---|---|
| Plain | Every value's bytes as [plain bytes](#plain-bytes) |
| Dictionary | The distinct values once, and a code per value |
| FSST | Every value's bytes, compressed with [FSST](#fsst) |
| FSST dictionary | The distinct values once, compressed with [FSST](#fsst), and a code per value |

The streams of each encoding and how a column announces it are the business of [v1](specification/v1.md#string-columns) and [v2](specification/v2.md#string-columns).

### Plain Bytes {#plain-bytes}

The bytes as they are.
Value `i` is the `lengths[i]` bytes that follow the first `lengths[0] + ... + lengths[i - 1]`.
Each value MUST be valid UTF-8.

[View example](inspector/app/?fixture=0x02%2Fprops_str_plain_np.mlt&at=column%5B0%5D){target=_blank .inspector-example} - several strings, each its length's worth of bytes in turn.

### Front Coding <span class="experimental"></span> {#front-coding}

Neighboring entries of a sorted dictionary often share a prefix, for example `Main Street`, `Main Street North` and `Maple Avenue`.
Front coding stores the length of the prefix shared with the previous entry, and only the suffix bytes.

[View example](inspector/app/?fixture=0x02%2Fprops_str_front_dict_np.mlt&at=column%5B0%5D){target=_blank .inspector-example} - a dictionary whose entries share prefixes.

The lengths stream that precedes the blob holds `2N` values: `N` shared-prefix lengths, then `N` suffix lengths.
The blob holds the `N` suffixes back to back.

```
entry[i] = entry[i - 1][..prefix_lengths[i]] ++ suffix[i]
```

The first entry's prefix length is always `0`.
A prefix length longer than the previous entry, a lengths stream with an odd count, or suffix bytes left over after the last entry MUST be rejected.

Entries are reconstructed sequentially.
Random access requires a scan from the start of the dictionary.
Prefix lengths are in bytes and may split a multi-byte character.
Only the reconstructed entry has to be valid UTF-8.

=== "Prefixes"

    --8<-- "diagrams/front-coding.svg"

=== "Values"

    ```
    entries:  ["Main Street", "Main Street North", "Maple Avenue"]
    prefixes: [0, 11, 2]
    suffixes: [11, 6, 10]
    lengths:  [0, 11, 2, 11, 6, 10]
    blob:     "Main Street" " North" "ple Avenue"
    ```

Front coding can be combined with [FSST](#fsst).
The corpus is front-coded first and then FSST-compressed.
An encoder SHOULD compare the stored size of each combination.

### FSST {#fsst}

Fast Static Symbol Table compression replaces frequent byte sequences of up to 8 bytes with one-byte codes.
Unlike a dictionary, it compresses strings that merely share substrings, such as localized country names.
It decodes quickly, since every code is one byte.

[View example](inspector/app/?fixture=0x02%2Fprops_str_fsst_dict_np.mlt&at=column%5B0%5D){target=_blank .inspector-example} - a symbol table and the codes into it.

An FSST-compressed blob comes with two streams that carry its symbol table:

| Stream | Holds |
|---|---|
| `SymbolLengths` | The byte length of each symbol, an integer stream |
| `SymbolTable` | The symbols, back to back, a plain byte blob |

There are at most `255` symbols, numbered `0` to `254` in the order the two streams list them.

The `Corpus` blob is a sequence of codes:

| Byte `b` | Meaning |
|---|---|
| `0`-`254` | Symbol `b`, expanded to its bytes |
| `255` | Escape: the next byte is output as it is |

A code naming a symbol the table does not have, or a corpus ending on an escape byte, MUST be rejected.

The corpus compresses all values as one buffer, so a symbol may span two values.
The lengths stream beside the corpus holds the **uncompressed** length of each value.
A decoder expands the whole corpus and then splits it by those lengths.

=== "Expansion"

    --8<-- "diagrams/fsst.svg"

=== "Values"

    ```
    symbols:      ["ab", "cd"]           SymbolLengths = [2, 2], SymbolTable = "abcd"
    values:       ["abcd", "abz"]        Lengths = [4, 3]
    corpus bytes: 00 01 00 FF 7A         ab cd ab <esc> z
    ```

The algorithm that trains the table is described by [Boncz, Neumann and Leis, *FSST: Fast Random Access String Compression*](https://www.vldb.org/pvldb/vol13/p2649-boncz.pdf).
Different implementations train different tables for the same input.
A decoder reads the table from the stream, so this only matters when comparing the output of two encoders.

### Dictionary {#string-dictionary}

The distinct values are stored once, and a code names one of them per element.
Repeated values such as a city or a country cost one code instead of their bytes.

[View example](inspector/app/?fixture=0x02%2Fprops_str_dict_bp_np.mlt&at=codes){target=_blank .inspector-example} - three distinct strings and one code per feature.

The codes are an unsigned integer stream, so any [logical](#logical-encodings) and [physical](#physical-encodings) encoding can compress them.
The dictionary is a byte blob, [plain](#plain-bytes), [front-coded](#front-coding) or [FSST](#fsst)-compressed.
Its lengths are those of the distinct values.

```
values: ["Oslo", "Bergen", "Oslo", "Oslo"]
codes:  [0, 1, 0, 0]
dict:   ["Oslo", "Bergen"]
```

A code at or past the dictionary's count MUST be rejected.
A dictionary beats plain strings once values repeat, and loses when they are mostly distinct, so an encoder SHOULD compare the stored size of both.

### Shared Dictionary {#shared-dictionary}

Several string columns, such as `name:en`, `name:de` and `name:fr`, index into one dictionary.
The dictionary is written once, and each member column then stores only its presence and its codes.

[View example](inspector/app/?fixture=0x02%2Fprops_shared_dict_bp.mlt&at=column%5B0%5D){target=_blank .inspector-example} - several columns reading one corpus.

The dictionary can be plain, front-coded or FSST-compressed, as for a single column.
See [v1](specification/v1.md#shared-dictionary-columns) and [v2](specification/v2.md#shared-dictionary-columns) for the group header each version writes.

## Vertex Streams

The vertex buffer holds $x$ and $y$ interleaved: $[x_0, y_0, x_1, y_1, \ldots]$.
Its words are 32-bit and signed.

### Componentwise Delta {#componentwise-delta}

Only v1 uses it.
Each coordinate is a delta to the same coordinate of the previous vertex.
`x` and `y` keep separate predecessors, both starting at `0`.
Each delta is [zigzag](#zigzag)-encoded.

[View example](inspector/app/?fixture=0x01%2Fline.mlt&at=stream%5B1%5D){target=_blank .inspector-example} - three vertices, each stored as its step from the one before.

```
dx[i] = x[i] - x[i - 1]        x[-1] = 0
dy[i] = y[i] - y[i - 1]        y[-1] = 0
words = [zigzag(dx[0]), zigzag(dy[0]), zigzag(dx[1]), zigzag(dy[1]), ...]
```

```
vertices: (100, 200), (105, 210), (102, 215)
deltas:   (100, 200), (5, 10), (-3, 5)
words:    [200, 400, 10, 20, 5, 10]
```

### Vertex Dictionary {#vertex-dictionary}

The distinct vertices are stored once in a `VertexDict` stream, and a `VertexOffsets` stream holds one index into them per vertex.
`VertexOffsets` is an ordinary unsigned integer stream.
`VertexDict` is a vertex stream.
In v1 it carries any of the encodings in this section, and in v2 it MUST be [Morton](#morton).

[View example](inspector/app/?fixture=0x02%2Fpoint_morton_dictionary.mlt&at=vertex_dict){target=_blank .inspector-example} - vertices stored once and indexed.

=== "Offsets"

    --8<-- "diagrams/vertex-dictionary-offsets.svg"

=== "Values"

    ```
    VertexOffsets: [0, 1, 2, 1, 0, 2]
    VertexDict:    [(0,0), (10,10), (20,20)]
    vertices:      (0,0), (10,10), (20,20), (10,10), (0,0), (20,20)
    ```

An offset at or past the dictionary's vertex count MUST be rejected.

#### Hilbert Order

v1 encoders SHOULD sort a dictionary that is not Morton coded along a Hilbert curve, so that the deltas between neighboring entries stay short.
The order is not part of the format.
A decoder resolves vertices through `VertexOffsets` and never depends on the order.

The reference encoders use the curve of the [`hilbert_2d`](https://crates.io/crates/hilbert_2d) crate's `Hilbert` variant on a $2^{\mathit{bits}} \times 2^{\mathit{bits}}$ grid.
`shift` and `bits` are derived as for [Morton](#morton) below, and each shifted coordinate is masked to 16 bits before it is placed on the grid.
Two vertices with the same curve key are one dictionary entry.

### Morton {#morton}

A Morton, or Z-order, code interleaves the bits of a coordinate pair into one integer.
Nearby vertices get nearby codes, so a sorted Morton dictionary has small deltas.
Only a `VertexDict` stream uses it.

[View example](inspector/app/?fixture=0x02%2Fpoint_morton_dictionary.mlt&at=vertex_dict){target=_blank .inspector-example} - vertices as Morton codes, delta-encoded.

The parameters are varints in the stream header:

| Parameter | Meaning |
|---|---|
| `bits` | Bits per axis, at most `16`. Only v1 stores it. |
| `shift` | Added to `x` and to `y` before interleaving, so that both are non-negative |

`bits > 16` MUST be rejected, and so MUST `shift > 2^31 - 1`.

A v2 stream stores only `shift`.
A v2 decoder decodes all 16 bits of each axis, as with `bits = 16`.

Encoders derive both from the whole layer's vertices.
`shift` is `-min` when the smallest coordinate `min` on either axis is negative, else `0`.
`bits` is the bit width of `max + shift`, the largest shifted coordinate.
A v2 encoder MUST NOT write a Morton dictionary when `max + shift` is `2^16` or more.

Encoding takes two steps.
Shift both coordinates, then interleave them: bit `i` of `sx` goes to bit `2i` of the code, and bit `i` of `sy` to bit `2i + 1`.

```rust
fn encode(x: i32, y: i32, bits: u32, shift: u32) -> u32 {
    let sx = (i64::from(x) + i64::from(shift)) as u32; // MUST be in 0..2^bits
    let sy = (i64::from(y) + i64::from(shift)) as u32;
    let mut code = 0;
    for i in 0..bits {
        code |= ((sx >> i) & 1) << (2 * i);
        code |= ((sy >> i) & 1) << (2 * i + 1);
    }
    code
}
```

Decoding walks the same bits back and undoes the shift.

```rust
fn decode(code: u32, bits: u32, shift: u32) -> (i32, i32) {
    let mut x = 0;
    let mut y = 0;
    for i in 0..bits {
        let mask = 1 << (2 * i);
        x |= (code & mask) >> i;
        y |= ((code >> 1) & mask) >> i;
    }
    (x.wrapping_sub(shift) as i32, y.wrapping_sub(shift) as i32)
}
```

=== "Bits"

    --8<-- "diagrams/morton.svg"

=== "Values"

    ```
    (x, y) = (5, 3), shift = 0, bits = 3
    sx = 0b101, sy = 0b011
    code bits, from bit 0: x0 y0 x1 y1 x2 y2 = 1 1 0 1 1 0
    code = 0b011011 = 27
    ```

The loops are the definition.
The reference Rust codec spreads all 16 bits of an axis at once with masks, which gives the same code for any `bits` up to `16`:

```rust
/// Bit `i` of `v` lands on bit `2i`.
fn spread(mut v: u32) -> u32 {
    v &= 0xFFFF;
    v = (v | (v << 8)) & 0x00FF_00FF;
    v = (v | (v << 4)) & 0x0F0F_0F0F;
    v = (v | (v << 2)) & 0x3333_3333;
    v = (v | (v << 1)) & 0x5555_5555;
    v
}

/// Bit `2i` of `v` lands on bit `i`.
fn compact(mut v: u32) -> u32 {
    v &= 0x5555_5555;
    v = (v | (v >> 1)) & 0x3333_3333;
    v = (v | (v >> 2)) & 0x0F0F_0F0F;
    v = (v | (v >> 4)) & 0x00FF_00FF;
    v = (v | (v >> 8)) & 0x0000_FFFF;
    v
}

let code = spread(sx) | (spread(sy) << 1);
let sx = compact(code);
let sy = compact(code >> 1);
```

The codes are stored as an integer stream of unsigned 32-bit words.
The stream holds the first code, then each code's difference from the previous one.
v1 names this `MortonDelta`; v2 names it `Morton` in the `Vertex` family.
There is no plain or RLE Morton encoding.

The deltas are plain differences, not ZigZag-encoded.
The dictionary is sorted ascending by code, so every difference is non-negative.

```
dict codes: [27, 30, 45]
words:      [27, 3, 15]
```

### Predicted Vertices <span class="experimental"></span> {#predicted-vertices}

Each vertex is stored as a residual, its difference from a guess made from the vertices decoded before it.
For most vertices the guess is an earlier vertex, so the residual is a plain delta.
It is the only encoding of a v2 vertex stream outside a [vertex dictionary](#vertex-dictionary).
The residuals are Rice coded with parameters per class of vertex.
It applies to `(x, y)` pairs and to [`(x, y, z)` triples](#predicted-triples), not to a [vertex dictionary](#vertex-dictionary).

The stream's [encoding byte](specification/v2.md#vertex-encoding-byte) holds the [header](#header), and `byte_length` covers the whole payload.

[View example](inspector/app/?fixture=0x02%2Fpoly_hole.mlt&at=vertices){target=_blank .inspector-example} - a polygon with a hole, its vertices stored as predicted residuals.

#### Header

The header is bits 6-1 of the stream's [encoding byte](specification/v2.md#vertex-encoding-byte), where bit 0 is the least significant bit.

--8<-- "diagrams/predicted-header.svg"

| Bits | Field | Values |
|---|---|---|
| 1 | start guess | `0` or `1`, the [start guess](#guesses) |
| 2-3 | line guess | `0` to `2`, the [line guess](#guesses), `3` reserved |
| 4 | copies | `1` the payload holds [vertex copies](#vertex-copies) |
| 5 | line references | `1` the payload holds [line endpoint references](#line-endpoint-references) |
| 6 | run-aligned | `1` the bit data is [run-aligned](#run-alignment) |

A line guess of `3` MUST be rejected.

#### Payload

--8<-- "diagrams/predicted-payload.svg"

A section is present when the [header](#header) fields named under it are set.

- The counts hold the number of [shared vertices](#shared-vertices) of each class, so the decoder knows how many residuals each class holds.
- The parameters and the bit data hold the residuals, see [Rice layout](#rice-layout).
- Without copies and line refs, the bit data runs to the end of the payload.
  With either, `byte_len` is a varint that holds the byte length of the bit data.
- The copy ops hold the [vertex copies](#vertex-copies), and the reference bits the [line endpoint references](#line-endpoint-references).
- With copies alone, the copy ops run to the end of the payload.
  With line refs alone, the reference bits do.
- With both, `ops_len` is a varint that holds the byte length of the copy ops.
  The reference bits start after them and run to the end of the payload.

The payload MUST be consumed exactly.

#### Runs and classes

A run is one polygon ring or one line part, taken from the deepest topology level of the layer.
A run with no vertex is skipped.
Points belong to no run.

Each vertex has one of six classes:

| Index | Class | Vertices | Guess |
|---|---|---|---|
| `0` | `start` | the first vertex of every run | the start guess |
| `1` | `point` | every vertex outside a run | $p_{i-1}$ |
| `2` | `ring` | every ring vertex after the first that is not a corner | $p_{i-1}$ |
| `3` | `corner` | the fourth vertex of a ring of exactly four vertices | $p_{i-3} + p_{i-1} - p_{i-2}$ |
| `4` | `line second` | the second vertex of every line part | $p_{i-1}$ |
| `5` | `line` | every line part vertex from the third on | the line guess |

The decoder derives the runs from the topology.
The class of every vertex and the vertex count of every class follow from the runs, so neither is stored.

#### Guesses

$p_i$ is vertex $i$ of the buffer, and $g_i$ is its guess.
$p_{i-1}$ is the vertex before it in the buffer, even across runs and features, and the origin for vertex $0$.
A guess reads decoded vertices, shared vertices included.
Every sum, difference and product wraps at 32 bits, per component.

The start guess, set by the [header](#header), is the guess for a `start` vertex:

- `0`: $p_{i-1}$.
- `1`: the first vertex of the run before this one, or the origin for the first run.
  Points between the runs do not change it.

The line guess, set by the [header](#header), is the guess for a `line` vertex:

- `0`: $p_{i-1}$.
- `1`: $2 p_{i-1} - p_{i-2}$ in a line part of six or more vertices, and $p_{i-1}$ in a shorter part.
- `2`: $2 p_{i-1} - p_{i-2}$.

Each residual on the [example](#predicted-example), a rectangle $p_0$ to $p_3$ and then a line part $p_4$ to $p_6$:

=== "Delta"

    `point`, `ring` and `line second` vertices store their delta from the vertex before, $p_i - p_{i-1}$.
    So do `start` vertices under start guess `0` and `line` vertices under line guess `0`.

    --8<-- "diagrams/predicted-guess-previous.svg"

=== "Run start"

    With start guess `1`, a `start` vertex stores its delta from the first vertex of the run before (solid arrow).
    With start guess `0`, it stores its delta from the vertex before, which is the last vertex of the run before (dashed arrow).

    --8<-- "diagrams/predicted-guess-run-start.svg"

=== "Corner"

    $$
    g_i = p_{i-3} + p_{i-1} - p_{i-2}
    $$

    The guess moves $p_{i-1}$ by the edge from $p_{i-2}$ to $p_{i-3}$.
    It completes the parallelogram, so it is exact for a rectangle.

    --8<-- "diagrams/predicted-guess-corner.svg"

=== "Line"

    $$
    g_i = 2 p_{i-1} - p_{i-2}
    $$

    The guess repeats the last step from $p_{i-1}$.
    It is exact for evenly spaced vertices on a straight line.

    --8<-- "diagrams/predicted-guess-line.svg"

#### Residuals

The residual of a vertex is its difference from its guess, per component:

$$
r_i = p_i - g_i
$$

Each component of $r_i$ is then [zigzag](#zigzag)-encoded to an unsigned 32-bit value.
Every vertex that is not [shared](#shared-vertices) has a residual, `x` then `y`, and then `z` on [triples](#predicted-triples).

#### Rice layout

Every class that holds a residual has a parameter byte, `k_x` in bits 0-3 and `k_y` in bits 4-7.
The parameter bytes follow each other in class order, and a class with no residual has none.
`k_x` and `k_y` may each be any value from `0` to `15`.

The bit data holds one codeword per residual in buffer order, `x` with the `k_x` of its vertex's class and `y` with its `k_y`.
On triples, each class also has a [z parameter byte](#predicted-triples).
`byte_len`, where present, MUST be minimal.

##### Codewords

A codeword stores the value `v` with the parameter `k`, and `q = v >> k`.
With `q < 16`, the codeword is `q` zero bits, one `1` bit, then the low `k` bits of `v`.
With `q >= 16`, the codeword is an escape: 16 zero bits, then `n` in 6 bits, then the `n` bits of `e = v - (16 << k)`.
`n` is the bit width of `e`, and `0` for `e = 0`.

--8<-- "diagrams/rice-codeword.svg"

##### Bit order

The bit data fills each byte from bit 0, its least significant bit, to bit 7, then the next byte.
Each field of a codeword is written from its least significant bit.
Codewords follow each other with no alignment, so a codeword may span several bytes, unless the payload is [run-aligned](#run-alignment).
The bits after the last codeword fill its byte with zeros.

A decoder counts zero bits, up to 16, at the start of each codeword:

- On a `1` bit after fewer than 16 zeros, `q` is the count of zeros, `r` is the next `k` bits, and `v = (q << k) + r`.
- After 16 zeros, `n` is the next 6 bits, `e` is the next `n` bits, and `v = (16 << k) + e`.

A payload MUST be rejected when:

- a parameter byte is missing,
- `byte_len` runs past the payload,
- the bit data ends inside a codeword,
- a whole byte of the bit data follows the last codeword,
- a padding bit is set,
- an escape has `n > 32`, or
- an escape decodes to `v > 2^32 - 1`.

=== "Bits"

    --8<-- "diagrams/rice-stream.svg"

=== "Values"

    ```
    parameters:   76 54 00 03 10           start, ring, corner, line second, line
    start:        (200, 400) with k 6, 7   000 1 000100 | 000 1 0000100
    ring:         (60, 0) with k 4, 5      000 1 0011 | 1 00000
    ring:         (0, 80) with k 4, 5      1 0000 | 00 1 00001
    corner:       (0, 0) with k 0, 0       1 | 1
    start:        (10, 10) with k 6, 7     1 010100 | 1 0101000
    line second:  (20, 0) with k 3, 0      00 1 001 | 1
    line:         (0, 4) with k 0, 1       1 | 00 1 0
    bit data:     88 20 04 39 08 84 57 2A C8 09
    ```

??? note "Choosing k"

    The Rust encoder picks `k_x` and `k_y` separately for each class.
    For each axis, it adds up the codeword bits of the class's residuals for every `k` from `0` to `15`.
    It keeps the `k` with the fewest bits, and the lowest `k` on a tie.
    On triples, it picks `k_z` the same way, and sets the zero flag when every `z` residual of the class is `0`.

#### Run alignment {#run-alignment}

With the run-aligned bit set, the bit data pads with zero bits to the next byte boundary before the first vertex of every run and of every point feature.
A point feature is a feature of type `Point`, `MultiPoint` or `Mesh`, and its first vertex is the first vertex its topology names.
In a layer without offset streams, feature `i` is vertex `i`.
A `TessPolygons` layer names no run and no point feature, so its bit data pads only at the end.

The padding comes before the vertex whether or not the vertex has a codeword, so a [shared vertex](#shared-vertices) pads too.
Padding at a byte boundary adds no bit, so the first vertex never pads, and boundaries with no codeword between them pad once.
Every padding bit MUST be `0`.
`byte_len`, where present, counts the padding bits.
The counts, the parameter bytes, the copy ops and the reference bits are the same as without run alignment.

[View example](inspector/app/?fixture=0x02%2Fmix_line_mpt_polyh_pt_run_aligned.mlt&at=vertices){target=_blank .inspector-example} - a line, a multipoint, a polygon with a hole and a point, each starting on a byte.

A line part of three vertices, a `MultiPoint` of two points and a `Point`, every residual a delta:

=== "Values"

    ```
    vertices:     (10, 10)  (12, 11)     (15, 13)  (40, 40)  (41, 42)  (39, 41)
    class:        start     line second  line      point     point     point
    feature:      line                             multipoint          point
    zigzag:       (20, 20)  (4, 2)       (6, 4)    (50, 54)  (2, 4)    (3, 1)
    ```

=== "Payload"

    ```
    encoding:     C0                    explicit count, run-aligned
    parameters:   33 33 01 12           start, point, line second, line
    bit data:     24 49 54 02           line part: 27 bits, 5 padding bits
                  40 01 5D 09           multipoint: 28 bits, 4 padding bits
                  37                    point: 8 bits
    payload:      33 33 01 12 24 49 54 02 40 01 5D 09 37
    ```

Without run alignment, the bit data of the same vertices is `24 49 54 02 0A E8 CA 1B`.

??? note "Why run alignment"

    A changed residual changes its codeword length, which shifts every later bit of unaligned bit data.
    A binary diff between two versions of a tile then grows with the bytes after the edit.
    With run alignment, the shift ends at the next run or point feature.

#### Example {#predicted-example}

A rectangle, then a line part of three vertices, with start guess `1` and line guess `2`:

=== "Values"

    ```
    vertices:     (100, 200)  (130, 200)  (130, 240)  (100, 240)  (105, 205)  (115, 205)    (125, 207)
    class:        start       ring        ring        corner      start       line second   line
    guess:        (0, 0)      (100, 200)  (130, 200)  (100, 240)  (100, 200)  (105, 205)    (125, 205)
    residual:     (100, 200)  (30, 0)     (0, 40)     (0, 0)      (5, 5)      (10, 0)       (0, 2)
    zigzag:       (200, 400)  (60, 0)     (0, 80)     (0, 0)      (10, 10)    (20, 0)       (0, 4)
    ```

=== "Payload"

    ```
    encoding:     8A                    explicit count, start guess 1, line guess 2
    parameters:   76 54 00 03 10
    bit data:     88 20 04 39 08 84 57 2A C8 09
    payload:      76 54 00 03 10 88 20 04 39 08 84 57 2A C8 09
    ```

#### Triples {#predicted-triples}

On [`(x, y, z)` triples](specification/v2.md#z-coordinates), every guess takes `z` from the same vertices as `x` and `y`, component by component.
The z axis byte precedes the payload, and the payload does not read it.

Each class that holds a residual has a z parameter byte right after its parameter byte:

| Bits | Field | Values |
|---|---|---|
| 0-3 | `k_z` | `0` to `15` |
| 4 | zero flag | `1` every `z` residual of the class is `0` and has no codeword |
| 5-7 | reserved | `0` |

A z parameter byte with a reserved bit set, or with the zero flag set and a nonzero `k_z`, MUST be rejected.

The codewords of a vertex are `x`, `y`, then `z` with the `k_z` of its class, unless the class has the zero flag.
A [copy](#vertex-copies) or a [line endpoint reference](#line-endpoint-references) writes the whole vertex, `z` included.

[View example](inspector/app/?fixture=0x02%2Fz_line_flat_predicted.mlt&at=vertices){target=_blank .inspector-example} - a contour line at 25 m, whose classes after `start` have the zero flag.

A line at 25 m on a 1 dm grid, every residual a delta:

=== "Values"

    ```
    vertices:     (100, 200, 250)  (110, 205, 250)  (120, 210, 250)  (135, 212, 250)
    class:        start            line second      line             line
    guess:        (0, 0, 0)        (100, 200, 250)  (110, 205, 250)  (120, 210, 250)
    residual:     (100, 200, 250)  (10, 5, 0)       (10, 5, 0)       (15, 2, 0)
    zigzag:       (200, 400, 500)  (20, 10, 0)      (20, 10, 0)      (30, 4, 0)
    ```

=== "Payload"

    ```
    encoding:     81                                explicit count, triples
    parameters:   87 08 23 10 24 10                 start, line second, line
    start:        (200, 400, 500) with k 7, 8, 8    0 1 0001001 | 0 1 00001001 | 0 1 00101111
    line second:  (20, 10) with k 3, 2, zero flag   00 1 001 | 00 1 01
    line:         (20, 10) with k 4, 2, zero flag   0 1 0010 | 00 1 01
    line:         (30, 4) with k 4, 2, zero flag    0 1 0111 | 0 1 00
    bit data:     22 85 94 9E A4 12 D5 05
    payload:      87 08 23 10 24 10 22 85 94 9E A4 12 D5 05
    ```

#### Shared vertices

A shared vertex is copied from, or refers to, a vertex decoded before it, and has no residual.

With copies or line references in the [header](#header), the counts hold one varint for each class that has a vertex, in class order.
Each count is the number of shared vertices of its class.
A class with no vertex has no count.

Every varint of the counts, `ops_len` and the copy ops MUST be minimal.
A count larger than the vertex count of its class MUST be rejected.

##### Vertex copies

A copy writes `n` consecutive vertices of the buffer from vertices decoded before them.
Each op is three varints:

| Varint | Value |
|---|---|
| `gap` | the vertices between the end of the previous copy, or vertex `0`, and the first vertex `d` of this copy |
| `dist << 1 \| backward` | the source starts at vertex `d - dist`, and steps backwards when `backward` is `1` |
| `n - 1` | the number of vertices copied, less one |

Copy vertex `k` is written to `d + k` from source vertex `s[k]`, with `s[0] = d - dist`.
When `s[0]` is in a ring, `s[k + 1]` is the next vertex of that ring after `s[k]`, and the last vertex wraps to the first.
Backwards it is the vertex before `s[k]`, and the first vertex wraps to the last.
When `s[0]` is in no ring, `s[k + 1]` is `s[k] + 1`, or `s[k] - 1` backwards.
The destination may cross runs and features.

=== "Copies"

    --8<-- "diagrams/vertex-copies.svg"

=== "Values"

    ```
    forward:   (0, 0) (7, 3) (9, 8) (50, 50) (0, 0) (7, 3) (9, 8)
               op 04 08 02     gap 4, dist 4, n 3: vertices 0 1 2 to 4 5 6
    backward:  (0, 0) (10, 0) (10, 10) (0, 10) (10, 10) (10, 0) (20, 0) (20, 10)
               op 04 05 01     gap 4, dist 2, n 2: vertices 2 1 to 4 5
    wrap:      (0, 0) (10, 0) (10, 10) (0, 10) (0, 10) (0, 0) (10, 0) (5, -20)
               op 04 02 02     gap 4, dist 1, n 3: vertices 3 0 1 to 4 5 6
    ```

A copy MUST be rejected when:

- `dist` is `0` or larger than `d`,
- it ends past the last vertex,
- a source vertex lies before vertex `0` or is not decoded before the vertex it writes, or
- `n` is `1` and `backward` is `1`.

##### Line endpoint references

The first vertex of every line part, and its last when the part has two or more vertices, may refer to a vertex of an earlier line part.
The line slots are the vertices of all earlier line parts in buffer order.
Ring and point vertices take no slot.

Such an endpoint takes a flag when the line slots hold a vertex and no copy writes it.
On a flag of `1`, an index follows, and the vertex is the slot it names.
An index into `n` slots takes `ceil(log2 n)` bits, and none for one slot.
Any slot that holds the position is valid.

The flags and indexes are written most significant bit first, in decoding order, and the last byte is padded with zeros.
An index past the slots, a missing bit, a set padding bit or a byte left over MUST be rejected.

=== "Bits"

    --8<-- "diagrams/line-endpoint-reference.svg"

=== "Values"

    ```
    part C:      (200, 100) (300, 100)     slots 0 and 1
    part D:      (300, 100) (300, 200)
    bits:        1 1 0 00000               D0: flag 1, index 1 of 2 slots | D1: flag 0
    references:  C0
    ```

#### Decoding

1. Take the header from bits 6-1 of the encoding byte.
2. Derive the runs from the topology, then the class of every vertex and the vertex count of every class.
3. With copies or line refs, read the counts.
   The residual count of a class is its vertex count less its count.
4. With copies and line refs, read `ops_len`.
5. Read the parameter byte of every class that holds a residual, in class order, each followed by its z parameter byte on triples.
6. With copies or line refs, read `byte_len`.
7. Take the bit data, then the copy ops and the reference bits from the rest of the payload.
8. Decode the vertices in buffer order:
    1. With run alignment, at the first vertex of a run or a point feature, skip the bit data to the next byte boundary.
    2. A vertex an op covers is the next vertex of its source.
    3. Otherwise, a line part endpoint with a flag of `1` is the slot its index names.
    4. Otherwise, the vertex is its guess plus the next residual in the bit data, read with the parameters of its class, with the zigzag undone.
9. Check that the bit data, the copy ops and the reference bits are consumed exactly.

Two squares that share a wall, then two line parts that meet, with start guess `1`, copies and line references:

```
vertices:    (0, 0) (100, 0) (100, 100) (0, 100)        ring A
             (100, 100) (100, 0) (200, 0) (200, 100)    ring B
             (200, 100) (300, 100)                      line part C
             (300, 100) (300, 200)                      line part D

encoding:    B2                           explicit count, start guess 1, copies, line references
counts:      02 01 00 00                  start (B0, D0), ring (B1), corner, line second
ops_len:     03
parameters:  06 57 00 66                  start, ring, corner, line second
byte_len:    0E
bit data:    81 22 83 00 20 5A 64 30 22 11 09 04 10 01
                                          A0 A1 A2 A3, B2 B3, C0 C1, D1
copy op:     04 05 01                     gap 4, dist 2 backward, n 2: A2 A1 to B0 B1
references:  C0                           D0: flag 1, index 1 of 2 slots | D1: flag 0
```

[View example](inspector/app/?fixture=0x02%2Fpoly_shared_wall_predicted.mlt&at=vertices){target=_blank .inspector-example} - three polygons, two of which share a wall of seven vertices.

??? note "Rust encoder"

    Under v2, every profile writes plain vertex streams as predicted vertices, raced against a Morton dictionary when fewer than two thirds of the vertices are distinct.
    `--profile fast_encoding` writes them with start guess `1` and line guess `1`, and shares no vertex.
    `--profile diffable` sets the run-aligned bit.
    The other profiles plan copies greedily: from each vertex it tries the latest 32 earlier vertices at the same position, both ways, and keeps the copy of two or more vertices that saves the most residual bytes over its op.
    A line endpoint refers to the first slot that holds its position.
    It prices each of the six guess pairs with no sharing, copies, line references and both.
    It writes the shortest, with the lowest header on a tie.

??? note "Sources"

    The streams follow the vertex-buffer pipeline of [Turtelll's thesis](https://turtelll.github.io/Thesis/), and the classes and [vertex copies](#vertex-copies) follow [mactrem's proposal](https://github.com/maplibre/maplibre-tile-spec/discussions/1921#discussioncomment-19862670).
