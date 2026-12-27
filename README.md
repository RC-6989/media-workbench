# Media Workbench

[Open Media Workbench](https://media-workbench-rust.vercel.app/) · [Try the pen tracer](https://media-workbench-rust.vercel.app/#pen) · [Sample sources](SAMPLES.md)

Media Workbench is a collection of six browser tools for handwriting, documents, photos and video. Open a file or try an example from real footage or photographs, adjust the result and download it. Your files stay in the browser. No account, API key or model download is required.

![Calligraphy in the pen tracking sample](dist/samples/writing.jpg)

## Tools

| Tool | Input and result |
| --- | --- |
| [Pen motion tracer](https://media-workbench-rust.vercel.app/#pen) | Track a visible part of a pen in video or reopen a track CSV. Review estimated strokes and export SVG, PNG or CSV. |
| [Document reassembly](https://media-workbench-rust.vercel.app/#strip) | Automatically locate, rotate and join strips or rectangular cross-cuts from one page or photo. |
| [Document scanner](https://media-workbench-rust.vercel.app/#scan) | Find the page, correct perspective and even out shadows. Adjust the corners if needed. |
| [Ink extractor](https://media-workbench-rust.vercel.app/#ink) | Straighten a page and separate strokes from uneven lighting. Save a transparent PNG. |
| [Image comparison](https://media-workbench-rust.vercel.app/#diff) | Compare two aligned images of the same size, adjust the change threshold and export a difference map. |
| [Scene detector](https://media-workbench-rust.vercel.app/#cuts) | Locate likely hard cuts by comparing color distributions across a grid of video regions. Review timestamps and export a storyboard or CSV. |

## Reassemble a photo or document

Choose one overhead photo of separated pieces or select 2–96 individual crops together. Keep the printed side facing up and leave visible space around each piece. A plain contrasting surface and even light give the detector the clearest edges. Use pieces from one complete page. Processing starts immediately.

The detector estimates the background from the perimeter and fits rotated rectangles around connected regions. The solver compares edge colors and gradients, searches both orientations of each piece and evaluates candidate row and column counts. Up to 15 strips can use an exact ordering search. Larger and two-dimensional layouts use a bounded search. The app has no copy of the original when ordering the pieces. The sample is a real photo digitally cut into eight rotated fragments.

The best matches come from complete grids of similar rectangular pieces with detail crossing the cuts. Blank margins, repeated patterns, uneven cross-cuts, touching pieces, missing fragments and heavy shadows can cause incorrect joins. A whole image may be upside down because a half-turn preserves every seam. Use Rotate if needed. The solver does not synthesize missing text.

## Scan or extract ink

Both tools look for the four edges of the page and remap the original pixels to a rectangle. A local estimate of paper brightness compensates for shadows and color casts. If no page boundary is clear, the full frame is kept. Compare the result with **Original** or use **Edit corners** to adjust the crop. For faint handwriting, reduce the cutoff. Glare, blur or an object covering the writing can destroy detail.

## Reconstruct handwriting

Use a steady camera. Keep the writing tool large in the frame, with a distinct visible detail and as little motion blur as possible. If the finished writing is visible in a photo, use **Ink extractor** to preserve the original letters.

1. Choose a clip and check the selected time range. Each run covers up to 900 samples. Choose a lower sampling rate or process longer clips in sections.
2. Choose **Barrel** for a visible length of shaft. Check the blue line or tap the shaft and then the nib. Manual selection puts the tip at the second tap unless you set **Hidden length**. If the nib is hidden, tap the last visible point toward it and adjust **Hidden length** to place the orange dot. Choose **Tip or grip** and tap a distinctive detail when only one part is visible. **Color** follows a contrasting marker.
3. Select **Trace pen**. Review the path alongside the video. Tap any stroke to inspect that moment. Automatic leveling assumes left-to-right writing. Adjust rotation, mirror, height or smoothing as needed. For an oblique view, use **Correct an angled view** and mark the corners of a known rectangle on the writing surface.
4. Review possible pen lifts. Fast movements can be real strokes and slow hovering can leave unwanted lines. Restore individual gaps, disable lift filtering, erase unwanted marks or remove a time interval.
5. Export PNG or SVG for the corrected view. CSV records the sampled frame coordinates, motion flags and rendered coordinates. **Open CSV** recomputes a review from the source points. Keep the video for retracking.

### When the paper is hidden

With a fixed camera, pause the pen for half a second at the top left, top right, bottom right and bottom left of a reference rectangle around the writing. Use the writer’s perspective. Pause once more at the first letter, then write. Keep the shaft visible throughout and complete the five pauses within the first 24 seconds. Trace the clip, open **Correct an angled view**, enter the rectangle's width divided by its height and select **Use five pauses**. The reference moves are excluded from the drawing and marked in the CSV.

This estimates the writing plane from movement. Existing clips without reference movements still have rotation, mirror and height controls. An edge-on view collapses the page into a line, and barrel tilt toward the camera can change the apparent length. Neither case has a unique reconstruction.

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

The browser checks compare reconstructed pixels with six source images across 44 trials, including JPEG recompression and rotated pieces. They also test separate strips, check a photographed receipt against annotated corners and verify transparency on a manuscript. Three projected pages with known geometry test shadow removal and stroke retention. These controlled tests do not measure performance on piles of physical shreds.

[Research notes](RESEARCH.md) discuss the model demonstrations that inspired the project. [Sample credits](SAMPLES.md) include source links, licenses and adaptations.
