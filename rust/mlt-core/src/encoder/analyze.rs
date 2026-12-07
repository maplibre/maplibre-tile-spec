#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
use crate::Analyze;
#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
use crate::decoder::StreamMeta;
#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
use crate::encoder::EncodedStream;

#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
impl Analyze for EncodedStream {
    fn for_each_stream(&self, cb: &mut dyn FnMut(StreamMeta)) {
        cb(self.meta);
    }
}
