"""Run a local YOLO + BoT-SORT baseline, retaining only the selected track ID.

Selection uses a reference box in the first frame. No automatic identity recovery
is attempted after a lost ID. Run from the project root with .venv/bin/python.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("YOLO_CONFIG_DIR", str(ROOT / ".cache/ultralytics"))
os.environ.setdefault("MPLCONFIGDIR", str(ROOT / ".cache/matplotlib"))
os.environ.setdefault("YOLO_AUTOINSTALL", "false")


def iou(a, b):
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    overlap = max(0, x2-x1) * max(0, y2-y1)
    return overlap / max(1, (a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - overlap)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=str(ROOT / ".cache/models/yolo11n.pt"))
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--start", type=float, default=36)
    parser.add_argument("--end", type=float, default=60)
    parser.add_argument("--box", type=float, nargs=4, default=[726, 450, 788, 592], help="x1 y1 x2 y2 in 1280x720 sample")
    args = parser.parse_args()
    import cv2
    from ultralytics import YOLO

    source = ROOT / "analysis/match-15min-sample.mp4"
    cap = cv2.VideoCapture(str(source))
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open {source}")
    fps = cap.get(cv2.CAP_PROP_FPS)
    width, height = int(cap.get(3)), int(cap.get(4))
    cap.set(cv2.CAP_PROP_POS_MSEC, args.start * 1000)
    raw_video = ROOT / "analysis/local-tracking-raw.mp4"
    output = ROOT / "analysis/local-tracking.mp4"
    writer = cv2.VideoWriter(str(raw_video), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        raise RuntimeError("Cannot initialize video output")
    model = YOLO(args.model)
    selected_id = None
    rows = []
    started = time.perf_counter()
    for index in range(round((args.end-args.start)*fps)):
        ok, frame = cap.read()
        if not ok:
            break
        result = model.track(frame, persist=True, tracker="botsort.yaml", classes=[0], conf=0.15, imgsz=960, device=args.device, verbose=False)[0]
        boxes = result.boxes
        candidates = []
        if boxes is not None and boxes.id is not None:
            candidates = list(zip(boxes.id.int().cpu().tolist(), boxes.xyxy.cpu().tolist(), boxes.conf.cpu().tolist()))
        if index == 0:
            if not candidates:
                raise RuntimeError("No tracked people detected in reference frame")
            best = max(candidates, key=lambda item: iou(item[1], args.box))
            if iou(best[1], args.box) < 0.25:
                raise RuntimeError("No detection sufficiently overlaps the selected player")
            selected_id = best[0]
        found = next((item for item in candidates if item[0] == selected_id), None)
        clip_time = args.start + index/fps
        row = {"clip_seconds": round(clip_time, 3), "recording_seconds": round(900+clip_time, 3), "track_id": selected_id, "status": "tracked" if found else "lost", "box": found[1] if found else None, "detector_confidence": found[2] if found else None}
        rows.append(row)
        if found:
            x1, y1, x2, y2 = map(int, found[1])
            cv2.rectangle(frame, (x1,y1), (x2,y2), (90,255,160), 3)
            cv2.putText(frame, f"Selected #4 | ID {selected_id}", (max(0,x1-50), max(65,y1-10)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (90,255,160), 2)
        state = "TRACKED - identity needs review" if found else "LOST - reselect player"
        color = (90,255,160) if found else (50,180,255)
        cv2.rectangle(frame, (0,0), (width,48), (15,25,20), -1)
        total_sec = int(900+clip_time)
        cv2.putText(frame, f"{total_sec//60:02}:{total_sec%60:02} | {state}", (16,32), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2)
        writer.write(frame)
        if index % 50 == 0:
            print(f"Processed {index+1} frames; {state}", flush=True)
    elapsed = time.perf_counter()-started
    cap.release()
    writer.release()
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_video), "-c:v", "libx264", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output)], check=True)
    summary = {"model": Path(args.model).name, "tracker": "BoT-SORT, default configuration", "device": args.device, "imgsz": 960, "clip_seconds": len(rows)/fps, "frames": len(rows), "wall_seconds_tracking": round(elapsed,2), "first_lost_recording_seconds": next((r["recording_seconds"] for r in rows if r["status"] == "lost"), None), "tracked_frames": sum(r["status"] == "tracked" for r in rows), "api_cost_usd": 0, "limitations": "Track ID continuity is not proof of correct identity. Requires visual validation; no automatic off-screen reacquisition.", "output": str(output)}
    (ROOT / "analysis/local-tracking-data.json").write_text(json.dumps({"summary":summary,"frames":rows}, indent=2)+"\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
