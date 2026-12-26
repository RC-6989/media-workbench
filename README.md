# Media Workbench

[Open Media Workbench](https://media-workbench-rust.vercel.app/) · [Try the pen tracer](https://media-workbench-rust.vercel.app/#pen) · [Sample sources](SAMPLES.md)

Media Workbench is a collection of six browser tools for handwriting, documents, photos and video. Open a file or try an example from real footage or photographs, adjust the result and download it. Your files stay in the browser. No account, API key or model download is required.

![Calligraphy in the pen tracking sample](dist/samples/writing.jpg)

## Tools

| Tool | Input and result |
| --- | --- |
| [Pen motion tracer](https://media-workbench-rust.vercel.app/#pen) | Track a visible part of a pen in video or reopen a track CSV. Review estimated strokes and export SVG, PNG or CSV. |
| [Document reassembly](https://media-workbench-rust.vercel.app/#strip) | Reorder 2–15 vertical strips using edge differences, then check each join. Requires pieces from a single page with similar heights. |
| [Document scanner](https://media-workbench-rust.vercel.app/#scan) | Adjust the corners of a photographed page and correct perspective, shadows or contrast. |
| [Ink extractor](https://media-workbench-rust.vercel.app/#ink) | Separate visible handwriting from light paper and save the ink as a transparent PNG. |
| [Image comparison](https://media-workbench-rust.vercel.app/#diff) | Compare two aligned images of the same size, adjust the change threshold and export a difference map. |
| [Scene detector](https://media-workbench-rust.vercel.app/#cuts) | Locate likely hard cuts by comparing color distributions across a grid of video regions. Review timestamps and export a storyboard or CSV. |

## Reconstruct handwriting

Use a steady camera. Keep the writing tool large in the frame, with a distinct visible detail and as little motion blur as possible. If the finished writing is visible in a photo, use **Ink extractor** to preserve the original letters.

1. Choose a clip and check the selected time range. Each run covers up to 900 samples. Choose a lower sampling rate or process longer clips in sections.
2. Choose **Barrel** for a visible length of shaft. Check the blue line or tap two points on the shaft in the direction of the tip. Set **Hidden length** to place the orange dot at the estimated tip. Choose **Tip or grip** and tap a distinctive detail when only one part is visible. **Color** follows a contrasting marker.
3. Select **Trace pen**. Review the path alongside the video. Tap any stroke to inspect that moment. Automatic leveling assumes left-to-right writing. Adjust rotation, mirror, height or smoothing as needed. For an oblique view, use **Correct an angled view** and mark the corners of a known rectangle on the writing surface.
4. Review possible pen lifts. Fast movements can be real strokes and slow hovering can leave unwanted lines. Restore individual gaps, disable lift filtering, erase unwanted marks or remove a time interval.
5. Export PNG or SVG for the corrected view. CSV records the sampled frame coordinates, motion flags and rendered coordinates. **Open CSV** recomputes a review from the source points. Keep the video for retracking.

### What the measurements mean

The tracker compares the first selected patch with later and earlier frames using normalized cross-correlation. It searches for changes in position and rotation and can project a hidden tip along the visible shaft. Single-point mode tracks the selected patch center. Camera motion, changes of depth, occlusion and switching grip can all distort a trace. A moving grip is only a proxy for the tip.

The tool estimates writing direction from point pairs, detects unusually fast movements and looks for large returns across the line. A four-corner calibration can map points back onto the page plane. **Frame coverage measures how often a feature was located.** A camera cannot reliably establish contact from motion alone. The tool produces an editable path and does not transcribe text.

## Development

The static site uses JavaScript, Canvas and browser video decoding. Vercel serves `dist` from the domain root. Run the site locally with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [localhost:8000](http://localhost:8000). Run the algorithm tests with Node.js 24.

```sh
node --test
```

GitHub Actions runs Chrome against each sample, checks exports and mobile layout, reopens a track and exercises perspective correction. Tests include rotated tracks, mirrored pages, partial shafts, missing frames and a moving point. Synthetic fixtures provide known coordinates for measuring error. Real recordings are checked separately and have no universal accuracy score.

[Research notes](RESEARCH.md) discuss the model demonstrations that inspired the project. [Sample credits](SAMPLES.md) include source links, licenses and adaptations.
