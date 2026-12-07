//! Triangle trees: a tessellation stored as two-bit symbols and the outline cycle of each tree.
//!
//! ```text
//! symbols   one per triangle (from, to, apex) entered across from->to, in preorder:
//!           bit 0 a child across to->apex, bit 1 a child across apex->from
//! cycles    per tree of n triangles: the root's from and to, then n apexes in in-order
//! ```

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use usize_cast::IntoUsize as _;

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::MltError::MalformedTriangles;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::errors::AsMltError as _;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::{Decoder, MltResult};

/// A tessellation as tree symbols and tree cycles.
#[cfg(feature = "simple-encoding")]
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct TriTrees {
    pub(crate) symbols: Vec<u32>,
    pub(crate) cycles: Vec<u32>,
    /// For each triangle in the order the trees decode, its index in the buffer they were coded from.
    pub(crate) order: Vec<u32>,
}

/// Code the triangles of each feature as trees, `tri_offsets` cumulative in triangles.
#[cfg(feature = "simple-encoding")]
pub(crate) fn encode_trees(indices: &[u32], tri_offsets: &[u32]) -> TriTrees {
    let mut out = TriTrees::default();
    let mut forest = Forest::default();
    let mut outline = Vec::new();
    for &[lo, hi] in tri_offsets.array_windows() {
        forest.grow(&indices[lo.into_usize() * 3..hi.into_usize() * 3]);
        for tree in 0..forest.roots.len() {
            // Rerooting a tree only rotates its outline, so each tree starts at its smallest vertex.
            // Consecutive trees' cycles then run on.
            forest.outline(forest.roots[tree] * 3, &mut outline);
            let start = (0..outline.len())
                .min_by_key(|&i| {
                    let (from, to) = forest.ends(outline[i]);
                    (from, to != from.wrapping_add(1))
                })
                .unwrap_or(0);
            outline.rotate_left(start);
            let first = out.order.len();
            forest.symbols(outline[0], &mut out.symbols, &mut out.order);
            for triangle in &mut out.order[first..] {
                *triangle += lo;
            }
            out.cycles.extend(outline.iter().map(|&s| forest.ends(s).0));
        }
    }
    out
}

/// No side: the twin of a side that joins nothing.
#[cfg(feature = "simple-encoding")]
const NO_TWIN: u32 = u32::MAX;

/// The side after side `side` of its triangle, side `3 * tri + k` running from vertex `k` to the next.
#[cfg(feature = "simple-encoding")]
fn next(side: u32) -> u32 {
    if side % 3 == 2 { side - 2 } else { side + 1 }
}

/// The other two sides of the triangle, in winding order after this one.
#[cfg(feature = "simple-encoding")]
fn other_sides(side: u32) -> [u32; 2] {
    let after = next(side);
    [after, next(after)]
}

/// A spanning forest over the triangles of one feature, its buffers kept for the next feature.
#[cfg(feature = "simple-encoding")]
#[derive(Default)]
struct Forest<'a> {
    indices: &'a [u32],
    /// The side of the tree neighbour across each side, or [`NO_TWIN`].
    twins: Vec<u32>,
    /// The triangle each tree was claimed from, in claim order.
    roots: Vec<u32>,
    /// Open-addressed table mapping each directed edge to its first side, or [`NO_TWIN`].
    heads: Vec<u32>,
    /// For each side, a later side carrying the same directed edge, or [`NO_TWIN`].
    ///
    /// For the first side of an edge (stored in [`Self::heads`]), [`Self::unclaimed_side`]
    /// advances this entry past sides whose triangles have been claimed.
    next_side: Vec<u32>,
    mask: usize,
    claimed: Vec<bool>,
    stack: Vec<u32>,
}

#[cfg(feature = "simple-encoding")]
impl<'a> Forest<'a> {
    /// Claim a tree from each unclaimed triangle in turn.
    ///
    /// A side joins the first unclaimed triangle holding the same edge reversed.
    #[cfg(feature = "simple-encoding")]
    fn grow(&mut self, indices: &'a [u32]) {
        self.indices = indices;
        let triangles = u32::try_from(indices.len() / 3).expect("fewer than 2^32 triangles");
        self.twins.clear();
        self.twins.resize(indices.len(), NO_TWIN);
        self.roots.clear();
        self.index_sides();
        self.claimed.clear();
        self.claimed.resize(indices.len() / 3, false);
        for root in 0..triangles {
            if self.claimed[root.into_usize()] {
                continue;
            }
            self.claimed[root.into_usize()] = true;
            self.roots.push(root);
            self.stack.push(root * 3);
            while let Some(entry) = self.stack.pop() {
                // Push `right` before `left` so the LIFO stack visits `left` first,
                // matching `symbols` preorder and keeping re-encodes idempotent.
                let [left, right] = other_sides(entry);
                for side in [right, left] {
                    let (from, to) = self.ends(side);
                    if let Some(child) = self.unclaimed_side(to, from) {
                        self.claimed[(child / 3).into_usize()] = true;
                        self.twins[side.into_usize()] = child;
                        self.twins[child.into_usize()] = side;
                        self.stack.push(child);
                    }
                }
            }
        }
    }

    fn ends(&self, side: u32) -> (u32, u32) {
        (
            self.indices[side.into_usize()],
            self.indices[next(side).into_usize()],
        )
    }

    fn slot_of(&self, from: u32, to: u32) -> usize {
        let mut h = from.wrapping_mul(0x9E37_79B9) ^ to.rotate_left(16).wrapping_mul(0x85EB_CA6B);
        h ^= h >> 16;
        h = h.wrapping_mul(0x7FEB_352D);
        h ^= h >> 15;
        h.into_usize() & self.mask
    }

    /// Link the sides sharing each directed edge in ascending side order and record each edge's
    /// first side in [`Self::heads`], so [`Self::unclaimed_side`] walks each side at most once.
    fn index_sides(&mut self) {
        let sides = u32::try_from(self.indices.len()).expect("fewer than 2^32 sides");
        let table_len = self
            .indices
            .len()
            .checked_mul(2)
            .and_then(|n| n.max(2).checked_next_power_of_two())
            .expect("edge table fits in memory");
        self.mask = table_len - 1;
        self.heads.clear();
        self.heads.resize(table_len, NO_TWIN);
        self.next_side.clear();
        self.next_side.resize(self.indices.len(), NO_TWIN);
        for side in (0..sides).rev() {
            let (from, to) = self.ends(side);
            let mut slot = self.slot_of(from, to);
            loop {
                let head = self.heads[slot];
                if head == NO_TWIN {
                    self.heads[slot] = side;
                    break;
                }
                if self.ends(head) == (from, to) {
                    self.next_side[side.into_usize()] = head;
                    self.heads[slot] = side;
                    break;
                }
                slot = (slot + 1) & self.mask;
            }
        }
    }

    /// The first unclaimed side running from `from` to `to`.
    fn unclaimed_side(&mut self, from: u32, to: u32) -> Option<u32> {
        let mut slot = self.slot_of(from, to);
        loop {
            let head = self.heads[slot];
            if head == NO_TWIN {
                return None;
            }
            if self.ends(head) == (from, to) {
                if !self.claimed[(head / 3).into_usize()] {
                    return Some(head);
                }
                let mut cur = self.next_side[head.into_usize()];
                while cur != NO_TWIN && self.claimed[(cur / 3).into_usize()] {
                    cur = self.next_side[cur.into_usize()];
                }
                self.next_side[head.into_usize()] = cur;
                return (cur != NO_TWIN).then_some(cur);
            }
            slot = (slot + 1) & self.mask;
        }
    }

    fn joins(&self, side: u32) -> bool {
        self.twins[side.into_usize()] != NO_TWIN
    }

    /// Append the symbol of each triangle of the tree entered across `entry`, in preorder,
    /// and the triangle itself to `order`.
    fn symbols(&mut self, entry: u32, out: &mut Vec<u32>, order: &mut Vec<u32>) {
        self.stack.push(entry);
        while let Some(entry) = self.stack.pop() {
            let [left, right] = other_sides(entry);
            order.push(entry / 3);
            out.push(u32::from(self.joins(left)) | (u32::from(self.joins(right)) << 1));
            for side in [right, left] {
                if self.joins(side) {
                    self.stack.push(self.twins[side.into_usize()]);
                }
            }
        }
    }

    /// The sides of the tree entered across `entry` that join nothing, in winding order from `entry`.
    fn outline(&mut self, entry: u32, outline: &mut Vec<u32>) {
        outline.clear();
        outline.push(entry);
        let [left, right] = other_sides(entry);
        self.stack.extend([right, left]);
        while let Some(side) = self.stack.pop() {
            match self.twins[side.into_usize()] {
                NO_TWIN => outline.push(side),
                child => {
                    let [left, right] = other_sides(child);
                    self.stack.extend([right, left]);
                }
            }
        }
    }
}

/// Rebuild three vertex indices per symbol from the trees.
///
/// Branch-free over the symbols: a node's flags move the stack pointer instead of choosing a path.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) fn decode_trees(
    symbols: &[u32],
    mut cycles: &[u32],
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    if symbols.iter().any(|&s| s > 3) {
        return Err(MalformedTriangles("symbol above 3"));
    }
    let triangles = symbols.len();
    u32::try_from(triangles).or_overflow()?;
    dec.consume_items::<u32>(triangles.saturating_mul(3))?;
    let sizes = subtree_sizes(symbols)?;
    let mut out = Vec::with_capacity(triangles * 3);
    // The stack grows only as deep as a tree goes, so it is not sized by the triangle count.
    let mut frames = vec![Frame::default(); 64];
    let mut root = 0;
    let inside = || MalformedTriangles("cycles end inside a tree");
    while root < triangles {
        let (&entry, rest) = cycles.split_first_chunk().ok_or_else(inside)?;
        let (apexes, later) = rest
            .split_at_checked(sizes[root].into_usize())
            .ok_or_else(inside)?;
        unfold(symbols, &sizes, root, entry, apexes, &mut frames, &mut out);
        root += apexes.len();
        cycles = later;
    }
    if !cycles.is_empty() {
        return Err(MalformedTriangles(
            "cycles hold more entries than the trees take",
        ));
    }
    Ok(out)
}

/// The triangle count of each node's subtree, and a zero past the last node.
///
/// A node's left subtree starts right after it and its right subtree right after that.
/// No stack is needed: walking backwards, both are sized already.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
fn subtree_sizes(symbols: &[u32]) -> MltResult<Vec<u32>> {
    let end = symbols.len();
    let mut sizes = vec![0u32; end + 1];
    let mut unfinished = 0;
    for (node, &symbol) in symbols.iter().enumerate().rev() {
        let (has_left, has_right) = (symbol & 1, symbol >> 1);
        // Every size spans no further than the end, so the right child is at most one past it.
        let left_size = sizes[node + 1] * has_left;
        let right_root = node + 1 + left_size.into_usize();
        let right_size = sizes[right_root] * has_right;
        unfinished |= has_left & u32::from(node + 1 == end);
        unfinished |= has_right & u32::from(right_root == end);
        sizes[node] = 1 + left_size + right_size;
    }
    if unfinished == 0 {
        Ok(sizes)
    } else {
        Err(MalformedTriangles("symbols end inside a tree"))
    }
}

/// A subtree still to unfold: the edge it is entered across, and where its apexes start.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
#[derive(Clone, Copy, Default)]
struct Frame {
    entry: [u32; 2],
    first_apex: u32,
}

/// Append the tree at `root`, entered across `from -> to`, taking each apex by the left subtree's size.
///
/// The frames pop in preorder, so the node a frame enters is the next one.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
fn unfold(
    symbols: &[u32],
    sizes: &[u32],
    root: usize,
    entry: [u32; 2],
    apexes: &[u32],
    frames: &mut Vec<Frame>,
    out: &mut Vec<u32>,
) {
    frames[0] = Frame {
        entry,
        first_apex: 0,
    };
    let mut pending = 1;
    for node in root..root + apexes.len() {
        pending -= 1;
        let Frame {
            entry: [from, to],
            first_apex,
        } = frames[pending];
        let symbol = symbols[node];
        let (has_left, has_right) = (symbol & 1, symbol >> 1);
        let left_size = sizes[node + 1] * has_left;
        let apex = apexes[(first_apex + left_size).into_usize()];
        out.extend_from_slice(&[from, to, apex]);
        if pending + 2 > frames.len() {
            frames.resize(frames.len() * 2, Frame::default());
        }
        // The right child goes under the left one, so the left one pops first.
        frames[pending] = Frame {
            entry: [from, apex],
            first_apex: first_apex + left_size + 1,
        };
        pending += has_right.into_usize();
        frames[pending] = Frame {
            entry: [apex, to],
            first_apex,
        };
        pending += has_left.into_usize();
    }
}

/// Whether both buffers hold the same triangles per feature, up to order and rotation.
#[cfg(feature = "simple-encoding")]
pub(crate) fn same_triangles(a: &[u32], b: &[u32], tri_offsets: &[u32]) -> bool {
    a.len() == b.len()
        && tri_offsets.array_windows().all(|&[lo, hi]| {
            let range = lo.into_usize() * 3..hi.into_usize() * 3;
            canonical(&a[range.clone()]) == canonical(&b[range])
        })
}

/// The triangles each rotated to start lexicographically smallest, then sorted.
#[cfg(feature = "simple-encoding")]
fn canonical(indices: &[u32]) -> Vec<[u32; 3]> {
    let mut tris: Vec<_> = indices
        .as_chunks::<3>()
        .0
        .iter()
        .map(|&t| {
            (0..3)
                .map(|r| {
                    let mut t = t;
                    t.rotate_left(r);
                    t
                })
                .min()
                .unwrap_or(t)
        })
        .collect();
    tris.sort_unstable();
    tris
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use super::*;
    use crate::test_helpers::{dec, starved_dec};

    /// Assert that decoded triangle `k` is input triangle `order[k]`, up to rotation.
    fn assert_order_names_decoded(input: &[u32], trees: &TriTrees) {
        let decoded = decode_trees(&trees.symbols, &trees.cycles, &mut dec()).unwrap();
        let input = input.as_chunks::<3>().0;
        let decoded = decoded.as_chunks::<3>().0;
        assert_eq!(trees.order.len(), decoded.len());
        for (back, &source) in decoded.iter().zip(&trees.order) {
            let [a, b, c] = input[source.into_usize()];
            assert!(
                [[a, b, c], [b, c, a], [c, a, b]].contains(back),
                "{back:?} decoded for input triangle {source}"
            );
        }
    }

    #[test]
    fn fan_with_a_hole_bridge_round_trips() {
        let triangles = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [4, 3, 5], [6, 7, 8]];
        let tri_offsets = [0, 4, 5];
        let trees = encode_trees(triangles.as_flattened(), &tri_offsets);
        assert_eq!(trees.symbols, [2, 2, 1, 0, 0]);
        assert_eq!(trees.cycles, [0, 1, 2, 3, 5, 4, 6, 7, 8]);
        let decoded = decode_trees(&trees.symbols, &trees.cycles, &mut dec()).unwrap();
        assert!(same_triangles(
            triangles.as_flattened(),
            &decoded,
            &tri_offsets
        ));
        assert_order_names_decoded(triangles.as_flattened(), &trees);
    }

    #[test]
    fn spec_example_encodes() {
        let triangles = [
            [1, 0, 2],
            [3, 6, 8],
            [7, 6, 3],
            [4, 3, 8],
            [7, 3, 5],
            [5, 4, 8],
            [8, 7, 5],
            [10, 9, 11],
        ];
        let trees = encode_trees(triangles.as_flattened(), &[0, 1, 8]);
        assert_eq!(
            trees,
            TriTrees {
                symbols: vec![0, 2, 1, 1, 2, 1, 0, 0],
                cycles: vec![0, 2, 1, 3, 6, 8, 7, 6, 3, 5, 4, 9, 11, 10],
                order: vec![0, 1, 3, 5, 6, 4, 2, 7],
            }
        );
        assert_order_names_decoded(triangles.as_flattened(), &trees);
    }

    #[test]
    fn spec_example_decodes() {
        let symbols = [0, 2, 1, 1, 2, 1, 0, 0];
        let cycles = [0, 2, 1, 3, 6, 8, 7, 6, 3, 5, 4, 9, 11, 10];
        let triangles = [
            [0, 2, 1],
            [3, 6, 8],
            [3, 8, 4],
            [4, 8, 5],
            [5, 8, 7],
            [5, 7, 3],
            [3, 7, 6],
            [9, 11, 10],
        ];
        assert_eq!(
            decode_trees(&symbols, &cycles, &mut dec()).unwrap(),
            triangles.as_flattened()
        );
    }

    #[test]
    fn no_symbols_decode_to_no_triangles() {
        assert_eq!(
            decode_trees(&[], &[], &mut dec()).unwrap(),
            Vec::<u32>::new()
        );
    }

    #[test]
    fn a_comb_of_100_two_child_triangles_outgrows_the_starting_stacks_and_round_trips() {
        let symbols = [vec![3; 100], vec![0; 101]].concat();
        let cycles: Vec<u32> = (0..203).collect();
        let triangles = decode_trees(&symbols, &cycles, &mut dec()).unwrap();
        assert_eq!(triangles.len(), 201 * 3);
        let trees = encode_trees(&triangles, &[0, 201]);
        assert_eq!(trees.symbols, symbols);
        assert_eq!(trees.cycles, cycles);
        assert_eq!(trees.order, (0..201).collect::<Vec<u32>>());
    }

    #[test]
    fn decoding_past_the_memory_budget_is_rejected() {
        let err = decode_trees(&[0], &[0, 1, 2], &mut starved_dec()).unwrap_err();
        assert!(
            matches!(err, crate::MltError::MemoryLimitExceeded { .. }),
            "{err:?}"
        );
    }

    #[test]
    fn every_input_of_up_to_6_symbols_decodes_three_indices_per_symbol_or_errs() {
        for symbol_count in 0..=6 {
            for digits in 0..5u32.pow(symbol_count) {
                let symbols: Vec<u32> = (0..symbol_count)
                    .map(|i| digits / 5u32.pow(i) % 5)
                    .collect();
                for cycle_count in 0..symbol_count + 5 {
                    let cycles: Vec<u32> = (0..cycle_count).collect();
                    if let Ok(triangles) = decode_trees(&symbols, &cycles, &mut dec()) {
                        assert_eq!(triangles.len(), symbols.len() * 3);
                    }
                }
            }
        }
    }

    #[test]
    fn random_triangle_soups_round_trip() {
        let mut state = 0x2545_f491_4f6c_dd1d_u64;
        let mut below = |bound: u32| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            u32::try_from(state % u64::from(bound)).unwrap()
        };
        for _ in 0..2000 {
            let vertex_count = 3 + below(8);
            let mut tri_offsets = vec![0];
            let mut indices = Vec::new();
            for _ in 0..=below(3) {
                let triangle_count = below(12);
                for _ in 0..triangle_count * 3 {
                    indices.push(below(vertex_count));
                }
                tri_offsets.push(tri_offsets.last().unwrap() + triangle_count);
            }
            let trees = encode_trees(&indices, &tri_offsets);
            let decoded = decode_trees(&trees.symbols, &trees.cycles, &mut dec()).unwrap();
            assert!(
                same_triangles(&indices, &decoded, &tri_offsets),
                "{indices:?} {tri_offsets:?}"
            );
            assert_order_names_decoded(&indices, &trees);
        }
    }

    #[test]
    fn repeated_faces_encode_without_quadratic_rescan() {
        let count = 50_000_u32;
        let degenerate = vec![0_u32; count.into_usize() * 3];
        let trees = encode_trees(&degenerate, &[0, count]);
        assert_eq!(trees.symbols.len(), count.into_usize());
        let decoded = decode_trees(&trees.symbols, &trees.cycles, &mut dec()).unwrap();
        assert_eq!(decoded, degenerate);
        assert_order_names_decoded(&degenerate, &trees);

        let pairs: Vec<u32> = (0..count)
            .flat_map(|i| if i % 2 == 0 { [0, 1, 2] } else { [2, 1, 0] })
            .collect();
        let pair_trees = encode_trees(&pairs, &[0, count]);
        assert_eq!(pair_trees.symbols.len(), count.into_usize());
        assert_order_names_decoded(&pairs, &pair_trees);
    }

    #[rstest::rstest]
    #[case::reordered_and_rotated(&[[0, 1, 2], [3, 4, 5]], &[[4, 5, 3], [1, 2, 0]], &[0, 2], true)]
    #[case::reversed_winding(&[[0, 1, 2]], &[[0, 2, 1]], &[0, 1], false)]
    #[case::moved_to_another_feature(&[[0, 1, 2], [3, 4, 5]], &[[3, 4, 5], [0, 1, 2]], &[0, 1, 2], false)]
    #[case::one_triangle_missing(&[[0, 1, 2], [3, 4, 5]], &[[0, 1, 2]], &[0, 1], false)]
    fn same_triangles_ignores_order_and_rotation_only(
        #[case] a: &[[u32; 3]],
        #[case] b: &[[u32; 3]],
        #[case] tri_offsets: &[u32],
        #[case] same: bool,
    ) {
        assert_eq!(
            same_triangles(a.as_flattened(), b.as_flattened(), tri_offsets),
            same
        );
    }

    #[rstest::rstest]
    #[case::symbol_above_3(&[4], &[0, 1, 2], "symbol above 3")]
    #[case::symbols_end_inside_a_tree(&[1], &[0, 1, 2, 3], "symbols end inside a tree")]
    #[case::cycles_end_before_the_root_edge(&[0], &[0], "cycles end inside a tree")]
    #[case::cycles_end_inside_a_tree(&[0], &[0, 1], "cycles end inside a tree")]
    #[case::cycles_too_long(&[0], &[0, 1, 2, 3], "cycles hold more entries than the trees take")]
    #[case::cycles_without_symbols(&[], &[0, 1, 2], "cycles hold more entries than the trees take")]
    fn malformed_trees_are_rejected(
        #[case] symbols: &[u32],
        #[case] cycles: &[u32],
        #[case] reason: &str,
    ) {
        let err = decode_trees(symbols, cycles, &mut dec()).unwrap_err();
        assert!(matches!(err, MalformedTriangles(r) if r == reason), "{err}");
    }
}
