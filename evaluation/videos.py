import sys

sys.stdout.reconfigure(line_buffering=True)
import cv2, requests, subprocess, tempfile, pathlib

urls = [
    "https://video.twimg.com/amplify_video/2131981699231997952/vid/avc1/1536x1200/S3Ej-CFWayIJSpDf.mp4?tag=29",
    "https://video.twimg.com/amplify_video/2131860984587513856/vid/avc1/896x1120/UDaJFgJ8EM8ZIrVU.mp4?tag=29",
    "https://video.twimg.com/amplify_video/2131599483364605952/vid/avc1/1924x1080/oKVJdS6OhkDgy-iF.mp4?tag=29",
    "https://video.twimg.com/amplify_video/2132156288263983120/vid/avc1/2160x1920/nPX_-v43EXCO3kc3.mp4?tag=29",
    "https://raw.githubusercontent.com/RiRi-y/unwritten-benchmark/main/samples/live%3A%20above/above-1_muted.mp4",
    "https://raw.githubusercontent.com/nedwalsch/penreader/main/samples/unwritten-why.webm",
    "https://raw.githubusercontent.com/Studeas/Dex-Writing/main/examples/feel-good.mov",
    "https://video.twimg.com/amplify_video/2132090326085165056/vid/avc1/886x1122/Yj1hLZpUfKm_NTDu.mp4",
    "https://video.twimg.com/amplify_video/2132064857096888320/vid/avc1/492x800/Hs5z0hCW-qTWpYSZ.mp4",
]


def frames(i):
    u = urls[i]
    path = str(tmp / ("clip" + pathlib.Path(u.split("?")[0]).suffix))
    r = requests.get(u, timeout=60)
    if r.status_code != 200:
        r.raise_for_status()
    open(path, "wb").write(r.content)
    cap = cv2.VideoCapture(path)
    fps = cap.get(5)
    print("INFO clip", i, len(r.content), cap.get(3), cap.get(4), fps, cap.get(7))
    while True:
        ok, a = cap.read()
        if not ok:
            break
        yield a, fps


# Only the camera view of the hand. Crop out captions, traces and writing.
crops = [
    (0, 0, 0.558, 0.596),
    (0, 0.063, 0.49, 0.278),
    (0, 0.74, 0.312, 0.999),
    (0.505, 0.002, 1, 0.493),
    (0, 0, 1, 0.438),
    (0, 0, 1, 0.438),
    (0, 0, 1, 1),
    (0, 0, 1, 0.39),
    (0, 0, 1, 1),
]
temp = tempfile.TemporaryDirectory()
tmp = pathlib.Path(temp.name)
for i, (l, t, r, b) in enumerate(crops):
    if ("--holdout" in sys.argv) != (i >= 6):
        continue
    path = str(tmp / "test.rgb")
    with open(path, "wb") as out:
        n = 0
        for j, (a, fps) in enumerate(frames(i)):
            if i == 3 and j / fps >= 4.0:
                break
            if j / fps + 0.00001 < n / 30:
                continue
            h, w = a.shape[:2]
            a = a[int(h * t) : int(h * b), int(w * l) : int(w * r)]
            h, w = a.shape[:2]
            s = min(1, 720 / max(h, w))
            w, h = round(w * s), round(h * s)
            out.write(
                cv2.cvtColor(
                    cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA),
                    cv2.COLOR_BGR2RGBA,
                ).tobytes()
            )
            n += 1
    if not n:
        raise ValueError("No frames decoded")
    subprocess.run(
        ["node", "evaluation/track.mjs", str(w), str(h), str(n), str(i), path],
        check=True,
    )
