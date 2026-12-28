# Reading pen motion

The browser estimates a two-dimensional stroke path from video. This is an experimental reader for short English words. It can be wrong even when the pen appears to be tracked well.

## How it works

1. Compare several early frames and vote for pairs of parallel moving edges. Fall back to a connected-component search when the shaft has strong contrast but little motion.
2. Follow the selected region with pyramidal Lucas–Kanade optical flow. Fit translation, rotation and scale to groups of consistent points. Use template correlation for recovery and look for the shaft again after extended loss.
3. Project an estimated point beyond the visible shaft. A single camera cannot determine the real hidden length or distinguish every hover. The display uses speed and line-return heuristics for provisional pen lifts.
4. Split the track at substantial gaps or travel intervals. Estimate the writing axis, resample by distance, and compute position, velocity and direction features. The reader considers both vertical orientations and several amounts of foreshortening.
5. Run four quantized spelling networks and a geometry model locally. Decode their character probabilities with a CTC prefix beam over an English word list. Withhold guesses when the networks disagree, alternatives are too close, or too many frames are missing. These checks reduce guessing but do not establish a probability of correctness.

## Candidate evaluation

**The candidate is not ready for release.** Tracking a shaft well does not imply a correct transcription. There is no calibration gesture, manual crop of the pen, or expected word in the input to the reader.

### Results on camera footage

The [nine-video run](https://github.com/RC-6989/media-workbench/actions/runs/52286312845) produced two correct first choices and seven abstentions. On the original six, the baseline returned only “why.” Both successes came from the Unwritten Benchmark. No multiword clip was transcribed correctly. The first-choice result of “above” needed dictionary support and also listed the incorrect alternative “debts.”

| Camera input | Frames with an estimated pose | First choice |
| --- | ---: | --- |
| Close barrel | 182 / 233 | No match |
| Distant hand | 701 / 706 | No match |
| Intermittent visibility | 256 / 747 | No match |
| Blue pen excerpt | 120 / 120 | No match |
| Unwritten live word | 154 / 154 | above · low confidence |
| Unwritten via PenReader | 124 / 124 | why |
| Dex-Writing | 388 / 388 | No match |
| Upright pen | 329 / 348 | No match |
| Close black pen | 299 / 300 | No match |

### Separate tests

- The six earlier camera recordings are development examples. The blue pen excerpt includes a drawing or partial text and is a tracking check. Counting six runs is useful for regression testing but not an estimate of English word accuracy.
- Three more public recordings were reserved while developing the reader. The [frozen first run](https://github.com/RC-6989/media-workbench/actions/runs/52284165959) returned no words on all three. On two it locked onto the background. Any detector changes made after this test used those clips for debugging. Follow-up runs on them are development results.
- In [Dex-Writing](https://github.com/Studeas/Dex-Writing) the author identifies the phrase as “Feel Good.” The [upright pen](https://x.com/EHuanglu/status/2132090341276959035) has a separate illustrated reconstruction, not a verified transcription. The [close black pen](https://x.com/gaoyy9/status/2132064896368205997) has no independently verified text. The last two can test tracking and whether anything was returned, but cannot establish transcription accuracy.

An [intermediate version](https://github.com/RC-6989/media-workbench/actions/runs/52284888644) read “foe in too” for “Feel Good.” Varying the assumed tip length did not resolve that error. The candidate now checks for both persistent space and faster travel between groups of strokes and requires a matching unconstrained spelling with a majority vote before reporting a fragment. This removed the false phrase. It did not recover the real one.

### Decoder diagnostic

Before the change to word boundaries, the [paired comparison](https://github.com/RC-6989/media-workbench/actions/runs/52284144570) used 64 paths composed from reserved UJI letters and 64 synthetic Penpal paths. Each path was also rotated, optionally reflected and distorted with shear, perspective, scale and noise. The 256 trials are paired, not 256 different recordings. The baseline uses the live two-model reader at commit 6a1071d. This checks recognition after tracking and cannot establish video accuracy.

| Reader | Exact first word | Incorrect first word | No output |
| --- | ---: | ---: | ---: |
| Baseline | 84 | 20 | 152 |
| Candidate | 151 | 41 | 64 |
| Candidate with a matching unconstrained spelling | 95 | 8 | 153 |

The third row of the table counts a suggestion only when at least one model also produced the same spelling without the dictionary. Other readings are marked **Low confidence** in the interface. This is an agreement signal, not calibrated confidence. 24 of the 64 synthetic words were outside the lexicon. Two of the four spelling models predate the word-disjoint split and may have seen the same spellings.

A [spacing-only experiment](https://github.com/RC-6989/media-workbench/actions/runs/52285593936) broke wide letters into fragments. Its 23 correct and 86 incorrect outputs exposed a regression that was invisible on the video examples. The [revised test run](https://github.com/RC-6989/media-workbench/actions/runs/52286312845) requires both space and faster travel. See `RESULT diagnostic` in the generalization job for the updated counts.

### Reproduce

Run from the repository root with Node 24 and Python 3. Install NumPy, Requests, OpenCV headless and PyArrow. The video checks download public clips to temporary storage on demand. Their availability depends on the hosts.

```sh
python3 evaluation/videos.py
python3 evaluation/videos.py --holdout
export TRAJECTORY_FILE="$(mktemp)"
python3 evaluation/paths.py
node evaluation/compare.mjs
```

Both video commands use the default 30 samples per second, a 720-pixel maximum side, automatic pen detection and 60% tip extension. The source crops for multi-panel videos exclude result graphics. No audio, pen coordinates or letter labels are supplied to the models. Browser seeking can change which frames are used.

The supplementary models have nine residual temporal convolutions and run in the same local worker as the two original models. A 64-channel reader uses perspective and drift augmentation. A 48-channel reader also models approach and release motion. The 32-channel geometry model estimates reflection and word length from the motion alone. It never sees a word list. The reader compares weighted and unweighted rankings and can override an erroneous geometry prediction when all four readers agree. The additional 997 dictionary entries come from repeated training spellings in Penpal.

To rebuild the supplementary models with CPU PyTorch 2.8 and the dependencies above, run `python3 training/supplement.py residual`, then repeat with `flight` and `orientation`. The scripts download the specified Penpal revision and the UJI letters and write quantized weights under `dist`. Run them in a separate checkout to avoid replacing the checked-in weights.

## Earlier development results on main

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
- [UJI Pen Characters v2](https://archive.ics.uci.edu/dataset/177/uji+pen+characters+version+2), UCI Machine Learning Repository, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The second model adds 42,976 composed words from real samples of individual letters. The letters were scaled, spaced and combined programmatically. The words are assembled from tablet input.
- The 8,500-entry lexicon ranks lowercase English words of 2–10 letters by frequency in public-domain Project Gutenberg titles 1342, 2701, 11, 1661, 84, 2600 and 1400. It has limited coverage of modern terms and names.

The original two models use 64 time steps and six dilated convolutions with 48 channels, followed by a 27-way character head. The models run inside a browser worker. No uploaded media goes to a model service.

## Rebuilding the models

Run `python training/train.py` and `python training/train.py --mixed` separately from the repository root. These scripts use Python with CPU PyTorch 2.8, NumPy, PyArrow and Requests. They read the first four groups from Penpal, use the fourth for validation and write quantized JSON files into the working directory. The mixed version reserves the final eight usable samples of each letter for evaluation. The sample order and training seed are fixed. Exact floating-point weights can vary by platform.

The first network decoded 411 of 512 held-out synthetic paths exactly before quantization. The mixed network decoded 261 of 512 paths in a different validation set, comprising 183 of 256 synthetic paths and 78 of 256 composed print paths. These measurements use greedy decoding without the dictionary. They do not measure video transcription accuracy.
