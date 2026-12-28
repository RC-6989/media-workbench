"""Rebuild one supplementary motion model from the repository root."""

import argparse

parser = argparse.ArgumentParser()
parser.add_argument("model", choices=["orientation", "flight", "residual"])
name = parser.parse_args().model
orientation = name == "orientation"
flight = name == "flight"
seed = {"orientation": 47, "flight": 133, "residual": 31}[name]
import requests, os, tempfile

scratch = tempfile.TemporaryDirectory()
parquet = os.path.join(scratch.name, "training.parquet")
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


import numpy as np, torch, torch.nn as nn, random, re, base64, json, itertools

torch.set_num_threads(3)
torch.manual_seed(seed)
random.seed(seed)
d = fetch()
# Train on continuous trajectories including unobserved in-air joins.
train = []
validation = []


def heldout(w):
    return sum(ord(c) * (j + 3) for j, c in enumerate(w.lower())) % 9 == 0


for i in range(4):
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


printed = []
from collections import Counter

counts = Counter(w for w, _ in train)
old = set(vocab)
extra = [w for w, n in counts.most_common() if n >= 2 and w not in old]
more = " ".join(extra)
vocab += extra
seen = [w for w in vocab if not heldout(w)]
unseen = [w for w in vocab if heldout(w)]
for i in range(51000 if orientation or flight else 77000):
    w = random.choice(unseen if i < 1024 else seen)
    if i % (8 if flight else 4) == 0:
        w = w.upper()
    elif i % 3 == 0:
        w = w.title()
    (printed if i < 1024 else train).append((w.lower(), compose(w, i < 1024)))
print("INFO sizes", len(train), len(validation), flush=True)


def pack(rows):
    words, xy = zip(*rows)
    return (
        torch.tensor(np.stack(xy), dtype=torch.float32),
        torch.tensor([[ord(c) - 96 for c in w] + [0] * (10 - len(w)) for w in words]),
        torch.tensor(list(map(len, words))),
    )


X, Y, L = pack(train)


def features(x, augment=False):
    n = len(x)
    if augment:
        if flight:
            # In-air approach and departure. Train the encoder to ignore a final
            # repositioning gesture instead of interpreting it as another letter.
            t = torch.linspace(0, 1, 64).view(1, 1, 64)
            pre = torch.rand(n, 1, 1).square() * 0.17 * (torch.rand(n, 1, 1) < 0.46)
            post = torch.rand(n, 1, 1).square() * 0.24 * (torch.rand(n, 1, 1) < 0.58)
            u = (t - pre) / (1 - pre - post)
            grid = torch.stack((u[:, 0] * 2 - 1, torch.zeros(n, 64)), dim=-1).unsqueeze(
                1
            )
            x = nn.functional.grid_sample(
                x.unsqueeze(2), grid, padding_mode="border", align_corners=True
            ).squeeze(2)
            x = (
                x
                + torch.minimum(u, torch.zeros_like(u)) * torch.randn(n, 2, 1) * 3.3
                + torch.relu(u - 1) * torch.randn(n, 2, 1) * 3.3
            )
        deviation = (
            [[0.18, 0.25], [0.075, 0.2]]
            if flight
            else (
                [[0.15, 0.30], [0.08, 0.28]]
                if orientation
                else [[0.14, 0.18], [0.054, 0.11]]
            )
        )
        # Hand slant, oblique scale, roll, tracking noise and time sampling
        m = torch.eye(2).repeat(n, 1, 1) + torch.randn(n, 2, 2) * torch.tensor(
            deviation
        )
        x = m.bmm(x) + torch.randn_like(x) * torch.rand(n, 1, 1) ** 2 * (
            0.045 if flight else 0.039
        )
        # Perspective and slowly varying tracking error.
        x = x / (1 + torch.randn(n, 1, 1) * 0.014 * x[:, :1]).clamp(0.62, 1.62)
        x = x + nn.functional.interpolate(
            torch.randn(n, 2, 6), size=64, mode="linear", align_corners=True
        ) * torch.rand(n, 1, 1) ** 2 * (0.09 if flight else 0.065)
        x = (
            x
            + (
                nn.functional.avg_pool1d(
                    nn.functional.pad(x, (2, 2), mode="replicate"), 5, stride=1
                )
                - x
            )
            * torch.rand(n, 1, 1)
            * 0.9
        )
    if orientation:
        # Match inference: sample at equal intervals of observed arc length.
        arc = nn.functional.pad(x.diff(dim=2).square().sum(1).sqrt().cumsum(1), (1, 0))
        dist = torch.linspace(0, 1, 64) * arc[:, -1:]
        hi = torch.searchsorted(arc, dist).clamp(1, 63)
        lo = hi - 1
        alpha = (dist - arc.gather(1, lo)) / (
            arc.gather(1, hi) - arc.gather(1, lo)
        ).clamp_min(1e-6)
        x = torch.lerp(
            x.gather(2, lo[:, None].expand(-1, 2, -1)),
            x.gather(2, hi[:, None].expand(-1, 2, -1)),
            alpha[:, None],
        )
    x = x - x.mean(2, keepdims=True)
    x = x / (x.amax(2, keepdims=True) - x.amin(2, keepdims=True))[:, 1:].clamp(min=0.01)
    d = nn.functional.pad(x.diff(dim=2), (1, 0))
    u = d / (d.square().sum(1, keepdims=True) + 0.00001).sqrt()
    return torch.cat((x * 0.8, d * 6, u, nn.functional.pad(u.diff(dim=2), (1, 0))), 1)


channels = 32 if orientation else (48 if flight else 64)


class Temporal(nn.Module):
    def __init__(self):
        super().__init__()
        self.layers = nn.ModuleList(
            [
                nn.Sequential(
                    nn.Conv1d(
                        channels if i else 8,
                        channels,
                        3,
                        padding=k,
                        dilation=k,
                        bias=False,
                    ),
                    nn.BatchNorm1d(channels),
                )
                for i, k in enumerate([1, 1, 2, 4, 1, 2, 4, 8, 1])
            ]
        )
        self.head = nn.Conv1d(channels, 10 if orientation else 27, 1)

    def forward(self, x):
        for i, layer in enumerate(self.layers):
            y = layer(x)
            x = nn.functional.dropout(
                torch.relu(y + (0.6 * x if i else 0)), 0.07, self.training
            )
        return self.head(x)


net = Temporal()
opt = torch.optim.AdamW(net.parameters(), lr=0.003)
steps = 3500 if orientation else (6000 if flight else 6800)
sched = torch.optim.lr_scheduler.OneCycleLR(
    opt, 0.005 if orientation else 0.004, steps, pct_start=0.07
)
ctc = nn.CTCLoss()
random.shuffle(validation)
if orientation:
    vx, _, vl = pack(validation[:256] + printed[:256])

    def labels(x):
        sign = torch.randint(2, (len(x),))
        x = x.clone()
        x[:, 1] *= 1 - 2 * sign[:, None]
        return net(features(x, True)).mean(dim=2), sign

    for i in range(steps):
        ix = torch.randint(len(X), (96,))
        net.train()
        out, sign = labels(X[ix])
        loss = nn.functional.binary_cross_entropy_with_logits(
            out[:, 0], sign.float()
        ) + nn.functional.cross_entropy(out[:, 1:], L[ix] - 2)
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 4)
        opt.step()
        sched.step()
        if i % 500 == 0 or i == steps - 1:
            net.eval()
            with torch.no_grad():
                pred, vs = labels(vx)
                print(
                    "INFO orientation,length",
                    i,
                    ((pred[:, 0] > 0) == vs).sum().item(),
                    (pred[:, 1:].argmax(1) + 2 == vl).sum().item(),
                    flush=True,
                )
    net.eval()
else:

    def decode(x):
        return "".join(chr(k + 96) for k, g in itertools.groupby(x) if k)

    for i in range(steps):
        ix = torch.randint(len(X), (64,))
        net.train()
        logits = net(features(X[ix], True)).permute(2, 0, 1)
        loss = ctc(logits.log_softmax(2), Y[ix], torch.full((len(ix),), 64), L[ix])
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 4)
        opt.step()
        sched.step()
        if i % 500 == 0 or i == steps - 1:
            net.eval()
            with torch.no_grad():
                items = validation[:256] + printed[:256]
                pred = [
                    decode(a) for a in net(features(pack(items)[0])).argmax(1).tolist()
                ]
                print(
                    "INFO",
                    i,
                    loss.item(),
                    sum(a == b[0] for a, b in zip(pred, items)),
                    sum(a == b[0] for a, b in zip(pred[256:], items[256:])),
                    flush=True,
                )
    net.eval()
export = []
for layer in [nn.utils.fusion.fuse_conv_bn_eval(*m) for m in net.layers] + [net.head]:
    w = layer.weight.detach().numpy()
    scale = float(np.max(np.abs(w)) / 127)
    export.append(
        [
            scale,
            base64.b64encode(np.rint(w / scale).astype("int8").tobytes()).decode(),
            layer.bias.tolist(),
        ]
    )
s = json.dumps(export, separators=(",", ":"))
open("dist/" + name + "-model.json", "w").write(s)
if name == "residual":
    open("dist/additional.txt", "w").write(more)
