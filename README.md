# Media Workbench

[Open the toolkit](https://media-workbench-rust.vercel.app/) · [Research notes](RESEARCH.md)

Media Workbench is a set of 18 browser tools for documents, images, video and audio. Drop in a file, adjust the controls and download the result. Processing happens on your device. No account, API key or model download is required.

[Try pen tracing](https://media-workbench-rust.vercel.app/#pen) · [Remove moving objects](https://media-workbench-rust.vercel.app/#clean) · [Detect cuts](https://media-workbench-rust.vercel.app/#cuts)

![Pen motion sample illustration](preview.svg)

## What you can do

| Input | Tools | Results |
| --- | --- | --- |
| Paper and handwriting | Document reassembly, document scanner, ink extractor | Reordered strips and seam scores, a straightened scan or a transparent signature |
| Images | Image comparison, redaction, palette picker, batch converter | Change maps, flattened redactions, color values or converted files in a ZIP |
| Video | Motion trails, color tracker, frame extractor | A motion map, timestamped coordinates, individual frames or a contact sheet |
| Handwriting | Pen motion tracer | Editable pen paths as SVG, PNG and timestamped coordinates |
| Computational photography | Crowd removal, light painting, scene detector, photo finish | A clean background, long exposure, scene timeline or time-slice image |
| Audio | Grid hum analyzer, room acoustics, stereo delay | Frequency drift, reverberation estimates, channel timing and downloadable measurements |

Try [document reassembly](https://media-workbench-rust.vercel.app/#strip). Select **Match edges** on the shuffled mountain photo. Swap any two strips by number and compare the seam score. Download the image or inspect individual joins in the CSV.

## Trace a pen without seeing the page

Open [Pen motion tracer](https://media-workbench-rust.vercel.app/#pen) and try the unmarked sample. For your own clip, use a stationary camera with a clear view of the pen’s back end and a length of barrel. If the automatic selection misses, tap the back end and then the exposed shaft nearest the grip. Set the orange dot over the estimated writing tip and select **Trace pen**.

The result is a projected two-dimensional path. The camera cannot tell whether the pen is touching the page, and out-of-plane rotation changes the estimate. A completely hidden pen provides no measurable path. The CSV includes raw coordinates, gaps and template correlation. Correlation is not a probability of correct handwriting.

## Analyze a recording

- [Grid hum](https://media-workbench-rust.vercel.app/#hum) can compare two frequency traces from the same grid. Export the longer recording’s CSV, then load a shorter clip and choose **Match reference CSV**. The offset is relative to that reference. A match alone cannot establish an exact date or location. [SWGDE guidance](https://www.swgde.org/documents/published-complete-listing/09-a-001-swgde-electric-network-frequency-discussion-paper/)
- [Room acoustics](https://media-workbench-rust.vercel.app/#room) compares isolated claps recorded with the same microphone. A simulated tail with a known decay tests the estimator. [Measurement method](https://pmc.ncbi.nlm.nih.gov/articles/PMC6375510/)
- [Stereo delay](https://media-workbench-rust.vercel.app/#stereo) inspects timing and polarity using synchronized left and right channels. The chart shows gaps when there is no clear match.

## How it works

- **Reassembly** measures the mean absolute RGB difference across each possible join. A bitmask dynamic program finds the minimum-cost order in O(n² 2ⁿ) time. The browser limits the search to 15 strips. Blank margins can make different orders equally plausible.
- **Scanning** maps the corners of a photographed page to a rectangle and samples the original image with bilinear interpolation.
- **Pen tracking** detects an elongated barrel, samples its appearance and estimates translation and rotation by normalized cross-correlation. A dashed extension projects the hidden tip. The tool leaves gaps when it loses the barrel. Scrub the source, correct the extension and remove pen lifts before exporting.
- **Temporal processing** takes a median across frames to recover a background or keeps peak channel values to build a light trail. A stationary subject will stay in the median. Scene detection compares color distributions in a 4 × 3 grid and can suppress a one-frame flash when neighboring frames match.
- **Motion** compares successive samples and can compensate for overall exposure changes. Color tracking follows a connected region. Camera shake and similar objects can still confuse the result.
- **Audio** runs in a local worker. The grid analyzer measures phase drift near 50 or 60 Hz and their first few harmonics. Stereo delay compares time shifts across the two channels. Room acoustics fits a line to a clap's decay between −5 and −25 dB. Uploads are limited to 80 MB and five minutes, or one minute for a clap.

The tools use JavaScript, Canvas and browser media APIs. Only bookmark IDs are saved in local storage. Supported codecs depend on your browser. Export your work before leaving a tool.

The [research brief](RESEARCH.md) examines 12 reported GPT‑6.3 Astra experiments. It separates direct model perception from software-assisted measurements and identifies claims that lack independent verification. Media Workbench works with visible or audible evidence. It does not infer passwords or reconstruct arbitrary cross-cut shreds.

## Deployment

Vercel serves the prebuilt `dist` directory from the domain root. Each tool has a shareable link such as `/#pen`. No build command is needed.

## Run locally

Serve the static files from the repository root with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [localhost:8000](http://localhost:8000). No package installation or build is required. Use Node.js 24 to run the test suite or regenerate the research page after editing the brief.

```sh
node --test
node research.mjs
```

GitHub Actions also runs `smoke.mjs` in Chrome, checks all 18 sample workflows for nonempty downloads and verifies the mobile catalog width.

The browser test also encodes an H.264 clip with an unmarked shaft moving over ruled paper. It compares downloaded coordinates to a known hidden tip and checks that complete occlusion produces a gap. In the [synthetic 320 × 220 test](https://github.com/RC-6989/media-workbench/actions/runs/52010811354), the tracker returned 57 points and left three occluded frames blank. Median tip error was 1.22 pixels on that clip. Performance on handheld video and real-world writing will vary.

Tests compare the ordering solver against exhaustive search through eight strips and check projection, image differences, palette extraction, ZIP structure, tracking, frequency estimation, channel delay and reverb decay.

## Assets

[Mountain](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) and [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) photos from Unsplash. DM Sans and Caveat are bundled with their [respective](dist/dmsans-license.txt) [licenses](dist/caveat-license.txt).
