# Reading pen motion

The browser estimates a two-dimensional stroke path from video. This is an experimental reader for short English words. It can be wrong even when the pen appears to be tracked well.

## How it works

1. Compare several early frames and vote for pairs of parallel moving edges. Fall back to a connected-component search when the shaft has strong contrast but little motion.
2. Follow the selected region with pyramidal Lucas–Kanade optical flow. Fit translation, rotation and scale to groups of consistent points. Use template correlation for recovery and look for the shaft again after extended loss.
3. Project an estimated point beyond the visible shaft. A single camera cannot determine the real hidden length or distinguish every hover. The display uses speed and line-return heuristics for provisional pen lifts.
4. Split the track at substantial gaps or travel intervals. Estimate the writing axis, resample by distance, and compute position, velocity and direction features. The reader considers both vertical orientations and several amounts of foreshortening.
5. Run two quantized temporal convolutional networks locally. Decode their character probabilities with a CTC prefix beam over an English word list. Withhold guesses when the networks disagree, alternatives are too close, or too many frames are missing. These checks reduce guessing but do not establish a probability of correctness.

## Scope and evaluation

The benchmark uses crops that exclude the ink, tip, video captions and predicted text. Camera regions were selected by hand from public demonstrations that contain several panels. No pen coordinates, word labels or calibration pauses go into the automatic detector. Clip selection and development used these recordings, so they are development checks, not a blind accuracy estimate. The first clip includes the original creator’s small tracking overlay. A track can drift onto the hand or background. The app never interprets frame coverage as word accuracy.

| Camera input | Frames returning a pose | Word output |
| --- | ---: | --- |
| [Close barrel](https://x.com/hqmank/status/2131982229488492833) | 217 / 233 | No match |
| [Distant hand](https://x.com/saad_im5/status/2131861614479769869) | 701 / 706 | No match |
| [Pen repeatedly leaves the frame](https://x.com/techguyver/status/2131599554143510807) | 398 / 747 | No match |
| [Blue pen, first four seconds](https://x.com/skalskip92/status/2132156440534270400) | 119 / 120 | No match |
| [Unwritten Benchmark, live word](https://github.com/RiRi-y/unwritten-benchmark) · above | 154 / 154 | No match |
| [Unwritten Benchmark, sample via PenReader](https://github.com/nedwalsch/penreader) · why | 124 / 124 | why |

The first four camera views show the upper pen and hand. For the last two tests, the lower portion of a real recording was removed before processing. No audio was used. The counts above use decoded RGB frames at 30 samples per second. Browser seeking and recompression may change the predictions. Most real clips still produce no usable word. Accurate paragraph transcription and recovery from arbitrary viewpoints remain unsolved.

## Training sources

- [Penpal](https://huggingface.co/datasets/breitburg/penpal), synthetic pen-down trajectories released under MIT by breitburg, revision 8dd7247be2b7027a7451d44592044a9721be43e4. The first network trained on 45,271 synthetic word paths.
- [UJI Pen Characters v2](https://archive.ics.uci.edu/dataset/177/uji+pen+characters+version+2), UCI Machine Learning Repository, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The second model adds 42,976 composed words from real samples of individual letters. The letters were scaled, spaced and combined programmatically. These are not videos of people writing whole words.
- The 8,500-entry lexicon ranks lowercase English words of 2–10 letters by frequency in public-domain Project Gutenberg titles 1342, 2701, 11, 1661, 84, 2600 and 1400. It has limited coverage of modern terms and names.

Both models use 64 time steps and six dilated convolutions with 48 channels, followed by a 27-way character head. The models run inside a browser worker. No uploaded media goes to a model service.

## Rebuilding the models

Run `python training/train.py` and `python training/train.py --mixed` separately from the repository root. These scripts use Python with CPU PyTorch 2.8, NumPy, PyArrow and Requests. They read the first four groups from Penpal, use the fourth for validation and write quantized JSON files into the working directory. The mixed version reserves the final eight usable samples of each letter for evaluation. The sample order and training seed are fixed. Exact floating-point weights can vary by platform.

The first network decoded 411 of 512 held-out synthetic paths exactly before quantization. The mixed network decoded 261 of 512 paths in a different validation set, comprising 183 of 256 synthetic paths and 78 of 256 composed print paths. These measurements use greedy decoding without the dictionary. They do not measure video transcription accuracy.
