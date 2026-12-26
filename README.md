# Media Workbench

[Open the toolkit](https://media-workbench-rust.vercel.app/) · [Research notes](RESEARCH.md)

Media Workbench is a set of 17 browser tools for documents, images, video and audio. Drop in a file, adjust the controls and download the result. Processing happens on your device. No account, API key or model download is required.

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
| Audio | Audio activity, audio trimmer | A timeline of sound and silence or a trimmed, optionally normalized WAV |

Try [document reassembly](https://media-workbench-rust.vercel.app/#strip). Select **Match edges** on the shuffled mountain photo. Swap any two strips by number and compare the seam score. Download the image or inspect individual joins in the CSV.

## How it works

- **Reassembly** measures the mean absolute RGB difference across each possible join. A bitmask dynamic program finds the minimum-cost order in O(n² 2ⁿ) time. The browser limits the search to 15 strips. Blank margins can make different orders equally plausible.
- **Scanning** maps the corners of a photographed page to a rectangle and samples the original image with bilinear interpolation.
- **Pen tracking** follows a visible colored marker in a fixed-camera recording. It rejects ambiguous matches and implausible jumps. Scrub the source, remove pen lifts and correct the smoothing before saving. It exports paths, not a transcription.
- **Temporal processing** takes a median across frames to recover a background or keeps peak channel values to build a light trail. A stationary subject will stay in the median. Scene detection compares color histograms, so a flash can register as a cut.
- **Motion** counts changes between sampled frames. A separate color tracker reports the center of matching pixels. Camera shake affects the motion map, and similarly colored objects can pull the center off target.
- **Audio** uses 20 ms windows to compare signal level against a threshold. Loud background noise counts as activity. Audio inputs are limited to 80 MB and 20 minutes.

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

GitHub Actions also runs `smoke.mjs` in Chrome, checks all 17 sample workflows for nonempty downloads and verifies the mobile catalog width.

Tests compare the ordering solver against exhaustive search through eight strips and check projection, image differences, palette extraction, ZIP structure, tracking, audio segmentation and WAV encoding.

## Assets

[Mountain](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) and [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) photos from Unsplash. DM Sans and Caveat are bundled with their [respective](dist/dmsans-license.txt) [licenses](dist/caveat-license.txt).
