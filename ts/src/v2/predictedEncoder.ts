import {
    COPIES_BIT,
    LINE_GUESS_SHIFT,
    LINE_REFERENCES_BIT,
    type PredictedHeader02,
    RUN_ALIGNED_BIT,
} from "./predictedDecoder.ts";

export function encodePredictedHeader02(header: PredictedHeader02): number {
    return (
        header.startGuess |
        (header.lineGuess << LINE_GUESS_SHIFT) |
        (header.copies ? COPIES_BIT : 0) |
        (header.lineReferences ? LINE_REFERENCES_BIT : 0) |
        (header.runAligned ? RUN_ALIGNED_BIT : 0)
    );
}
