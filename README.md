# Media Workbench

[Open Media Workbench](https://media-workbench-rust.vercel.app/) · [Try the pen tracer](https://media-workbench-rust.vercel.app/#pen) · [Sample sources](SAMPLES.md)

Media Workbench is a collection of six browser tools for handwriting, documents, photos and video. Open a file or try an example from real footage or photographs, adjust the result and download it. Your files stay in the browser. No account or API key is required. The word reader loads local models from the site and runs them in the browser.

![Calligraphy in the pen tracking sample](dist/samples/writing.jpg)

## Tools

| Tool | Input and result |
| --- | --- |
| [Pen motion tracer](https://media-workbench-rust.vercel.app/#pen) | Track a visible shaft, estimate strokes and try English word recognition (beta). Export SVG, PNG or CSV. |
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

## Read handwriting from motion

Open the [pen tracer](https://media-workbench-rust.vercel.app/#pen), choose a video and tap **Analyze video**. No gestures, markers or calibration are required. **Try hidden handwriting** runs the same detector and reader on a cropped recording of a real writer. The separate calligraphy example starts with a manually marked pen.

For the best chance of a readable path, use a steady close-up of one English word. Keep the shaft and grip in frame. Several local neural networks compare the motion with English spellings. A separate model estimates orientation and letter count. If the models disagree or tracking breaks down, the tool can return **No reliable word match**. Guesses can still be wrong. The reader is experimental and has limited success on real recordings.

- Tap an estimate’s timestamp to inspect it. Trim the clip and analyze again to isolate a word. Each pass covers up to 900 samples.
- To correct the track, tap the shaft and then the nib. For an obscured nib, tap the last visible point along the shaft and adjust **Hidden length**. Use **Tip or grip** to follow just one feature. Choose **Trace selection** to follow your points.
- Review the trace for jumps and possible lifts. Adjust rotation, flip the view, correct perspective from visible corners or erase unwanted strokes. Motion alone cannot prove pen contact or uniquely recover depth.
- Export PNG or SVG for the corrected drawing. CSV keeps source coordinates, motion flags and rendered points. Reopen a CSV to review the path again.

[Model details and results on nine real clips](HANDWRITING.md) explain the training data, limitations and errors.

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
