import requests, os, tempfile

scratch = tempfile.TemporaryDirectory()
parquet = os.path.join(scratch.name, "paths.parquet")
src = "https://huggingface.co/datasets/breitburg/penpal/resolve/8dd7247be2b7027a7451d44592044a9721be43e4/train.parquet"
import pyarrow.parquet as pq


def fetch():
    r = requests.get(src, headers={"Range": "bytes=-8388608"}, stream=True, timeout=50)
    print("INFO header", r.status_code, r.headers.get("content-range"))
    if r.status_code == 206:
        size = int(r.headers["content-range"].split("/")[-1])
        with open(parquet, "wb") as f:
            f.seek(size - 8388608)
            f.write(r.content)
        d = pq.ParquetFile(parquet)
        print(
            "INFO groups",
            d.num_row_groups,
            d.metadata.row_group(0).num_rows,
            d.metadata.row_group(0).total_byte_size,
        )
        with open(parquet, "r+b") as f:
            f.write(
                requests.get(
                    src + "?download=true",
                    headers={"Range": "bytes=0-165000000"},
                    timeout=90,
                ).content
            )
    else:
        r.raise_for_status()
        with open(parquet, "wb") as f:
            for chunk in r.iter_content(1024 * 1024):
                f.write(chunk)
    return pq.ParquetFile(parquet)


import numpy as np, random, re, json

random.seed(31274)
d = fetch()
# Train on continuous trajectories including unobserved in-air joins.
train = []
validation = []


def heldout(w):
    return sum(ord(c) * (j + 3) for j, c in enumerate(w.lower())) % 9 == 0


for i in [3]:
    for batch in d.iter_batches(
        256, row_groups=[i], columns=["text", "strokes", "author"]
    ):
        for row in batch.to_pylist():
            words = row["text"].split()
            if len(words) != len(row["strokes"]):
                continue
            for w, st in zip(words, row["strokes"]):
                if not re.fullmatch("[A-Za-z]{2,10}", w):
                    continue
                xy = np.asarray([[p["x"], p["y"]] for s in st for p in s["points"]])
                if len(xy) < 10 or np.ptp(xy[:, 1]) < 4:
                    continue
                arc = np.r_[0, np.linalg.norm(np.diff(xy, axis=0), axis=1).cumsum()]
                xy = np.array(
                    [np.interp(np.linspace(0, arc[-1], 64), arc, v) for v in xy.T]
                )
                xy = (xy - xy.mean(1, keepdims=True)) / max(1, np.ptp(xy[1]))
                if heldout(w) == (i == 3):
                    (validation if i == 3 else train).append((w.lower(), xy))
# Composite words from real UJI Pen Characters v2 tablet samples, preserving
# stroke order and varying letter spacing, size, baseline and slant.
import io, zipfile, collections

archive = requests.get(
    "https://archive.ics.uci.edu/static/public/177/uji+pen+characters+version+2.zip",
    timeout=40,
)
archive.raise_for_status()
raw = (
    zipfile.ZipFile(io.BytesIO(archive.content))
    .read("ujipenchars2.txt")
    .decode("latin1")
)
glyphs = collections.defaultdict(list)
for block in raw.split("WORD ")[1:]:
    c = block.split()[0]
    if not re.fullmatch("[A-Za-z]", c):
        continue
    coords = [
        int(v)
        for line in block.splitlines()
        if "POINTS" in line
        for v in line.split("#")[-1].split()
    ]
    xy = np.array(coords, dtype=float).reshape(-1, 2)
    if len(xy) < 4 or np.ptp(xy[:, 1]) < 2:
        continue
    xy = (xy - xy.min(0)) / np.ptp(xy[:, 1])
    if np.ptp(xy[:, 0]) > 2:
        continue
    glyphs[c].append(xy)
print("INFO UJI letters", len(glyphs), sum(map(len, glyphs.values())), flush=True)
vocab = open("dist/words.txt").read().split()


def compose(w, holdout):
    x = 0
    paths = []
    for ch in w:
        glyph = random.choice(glyphs[ch][-8:] if holdout else glyphs[ch][:-8]).copy()
        h = random.uniform(0.88, 1.15) * (
            1.55 if ch in "bdfhijkltgypq" or ch.isupper() else 1
        )
        glyph[:, 1] = (
            glyph[:, 1] * h
            - h
            + random.uniform(-0.12, 0.12)
            + (0.5 if ch in "qypgj" else 0)
        )
        glyph[:, 0] = x + glyph[:, 0] * h * random.uniform(0.8, 1.15)
        x = glyph[:, 0].max() + random.uniform(0.05, 0.38)
        paths.append(glyph)
    xy = np.concatenate(paths)
    arc = np.r_[0, np.linalg.norm(np.diff(xy, axis=0), axis=1).cumsum()]
    xy = np.array([np.interp(np.linspace(0, arc[-1], 64), arc, v) for v in xy.T])
    return (xy - xy.mean(1, keepdims=True)) / np.ptp(xy[1])


# A diagnostic for the motion decoder only. Reserve letter examples, use
# distinct words, and measure the same word under two camera transforms.
rng = np.random.default_rng(5674)


def oblique(xy):
    theta = rng.uniform(-np.pi, np.pi)
    c, s = np.cos(theta), np.sin(theta)
    v = rng.choice([-1, 1]) * rng.uniform(0.45, 1.2)
    h = rng.uniform(-0.48, 0.48)
    x, y = xy
    out = np.array([[c, -s], [s, c]]) @ np.stack([x + h * y, v * y])
    out /= np.maximum(0.6, 1 + rng.uniform(-0.05, 0.05) * x)
    return out + rng.normal(0, 0.012, out.shape)


rows = []
for source in ["composed", "synthetic"]:
    if source == "synthetic":
        random.shuffle(validation)
        pool = list(dict(validation).items())
    else:
        pool = [(w, None) for w in vocab if heldout(w) and 3 <= len(w) <= 9]
    random.shuffle(pool)
    for w, xy in pool[:64]:
        if xy is None:
            xy = compose(w, True)
        for view, data in [("clean", xy), ("oblique", oblique(xy))]:
            rows.append([source, view, w, (50 * data).T.round(4).tolist()])
json.dump(rows, open(os.environ["TRAJECTORY_FILE"], "w"))
