# Touchline

A local soccer video review studio with player contributions, match stats, and experimental near-goal detection. It runs on your computer: no video uploads, API key, or paid AI service is required.

**This is an offline prototype, not live tracking or an automatic match-statistics service.** Drawing a goal box saves a reference image. **Find moments** processes a selected video range; playback then displays saved detections. Goals, assists, corners, and fouls enter the statistics only after human review.

## Features

- Local MP4 playback with seeking, playback speed, and keyboard shortcuts.
- Goal A / Goal B reference selection, including multiple views of each goal.
- YOLO ball detection and appearance-based goal reacquisition after camera changes.
- Near-goal suggestions with replay, classification, dismissal, and coverage reporting.
- Goals, assists, fouls, per-player totals, and corner-to-goal conversion.
- Editable event timeline, deletion with undo, and MP4 highlight export.
- Browser-local saving, JSON backup/restore, and CSV export.
- Responsive desktop and mobile layouts.

## Quick start

Requires **Node.js 20+**. MP4 highlight export requires **FFmpeg** on your PATH. The Node application uses built-in modules; there are no npm dependencies to install.

```sh
git clone https://github.com/JaLnYn/touchline-soccer-tracker.git
cd touchline-soccer-tracker
MATCH_VIDEO='/absolute/path/to/your-recording.mp4' npm start
```

Open **http://127.0.0.1:5173**. The server binds only to the local loopback interface.

Alternatively, copy `touchline.local.example.json` to `touchline.local.json`, update the video path, and run `npm start`. The local config is ignored by Git. `MATCH_VIDEO` takes precedence over that setting. Without either, the app looks for `videos/match.mp4`.

Use `PORT=5174 npm start` if port 5173 is occupied. Recordings, sample clips, model weights, generated analysis, and computer-specific settings are not included in this repository. The example match/team labels can be changed in `public/index.html` and `public/app.js`.

## Enable the local detector

Manual tagging and playback work without Python. Near-goal scans additionally require **Python 3.12**, the Python dependencies, and YOLO11n weights. The following setup was tested on Apple Silicon macOS with Node 24; commands assume a Unix-style virtual environment.

```sh
python3 -m venv .venv
.venv/bin/pip install -r analysis/requirements-tracking.txt
mkdir -p .cache/models
curl -L --fail https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt -o .cache/models/yolo11n.pt
```

Dependencies and model weights retain their respective upstream licenses.

## How to use it

1. **Choose a recording.** The selector lists configured files that exist locally. The repository includes optional sample-file entries; they appear only when those files exist.
2. **Show each goal once.** Pause with a goal mouth visible, click its **Mark in video** button, and draw around the posts and crossbar. Mark the other end as Goal B when it is visible. Keep A and B tied to the same physical ends, rather than teams. A second goal is optional.
3. **Choose a range using the video player's clock.** For a five-minute clip, `0:01` to `4:49` means that portion of the clip. Scan ranges are limited to ten minutes. The helper text shows equivalent original-recording timestamps when a clip has an offset.
4. **Click Find moments and wait.** This starts the local CPU worker. Drawing or pressing Play does not start tracking. Reference images can be before or after the selected scan range, provided they belong to the same recording.
5. **Review the results.** Replay suggestions and recovery timestamps, then classify an event or dismiss it. Dashed amber boxes are reference selections; solid boxes are detections from the completed scan. The player warns when your current marks differ from the saved result.
6. **Improve difficult views when needed.** The detector keeps searching after losing a goal. Extra reference views can help with different zoom, angle, or occlusion. The results distinguish located goal time from unmatched intervals.

The **saved example marks** button applies only to the optional project sample clips. They are not general goal coordinates for other recordings.

For manual tags, expand **Open manual tagging** or use **G** (goal), **C** (corner), and **F** (foul). **Space** plays/pauses; **left/right arrows** seek five seconds. Toolbar buttons seek ten seconds. Shortcuts are disabled in forms.

Goal and foul tags accept player names or jersey numbers. A goal can have one assister and can link to an earlier corner for the same team. Click a timeline timestamp to replay the event; use its download icon to export up to ten seconds before and after it.

## What the detector does

YOLO11n detects people and sports balls. It does **not** directly classify soccer goals, assists, corners, or fouls.

For each user-marked goal, OpenCV SIFT learns visual features from the marked region and surrounding background. Mutual feature matching and RANSAC geometry locate that reference in later frames. Background support, spatial spread, and geometric checks reject weak matches. Ambiguous matches assigning the same region to both goals are rejected. Automatic reacquisition requires two consistent matches; optical flow can bridge at most one second without renewed reference verification.

Ball detections near an expanded goal rectangle become **review candidates**, not confirmed scoring events. Proximity is measured in image coordinates, not physical pitch distance. Processing samples two frames per second, so short actions can be missed. Matching can fail or drift with poor references, repetitive scenery, large appearance changes, or occlusion. Ball detections may be missing or incorrect. Unmatched time is unknown, not evidence of no chances.

## Statistics and saving

- Goals, corners, and fouls are reviewed tags; untagged activity is unknown.
- Fouls are attributed to the committing player/team.
- Assists count when an assister is named on a goal. Scorer and assister must differ.
- Corner conversion is the number of uniquely linked scoring corners divided by tagged corners. A corner must precede its goal, belong to the same team, and link to at most one goal. With no corners, conversion displays a dash.
- Deleting a linked corner keeps the goal and removes the link. Undo restores both.

Events, goal references, scan ranges, dismissals, and playback position are saved in this browser's localStorage, scoped by recording ID. Export JSON for a backup; import restores events and, when present, goal setup. CSV is intended for spreadsheets. Clearing browser data, switching browsers/origins, or private browsing can isolate or remove saved data.

When changing to an unrelated recording, use a distinct media ID in `server.mjs`, or export and clear the previous browser data for that ID. Recordings are currently configured locally rather than uploaded through the browser.

The server exposes configured videos and app assets only. Clip exports use temporary files removed after export. The optional Google Fonts stylesheet makes a font request; system-font fallbacks work offline.

## Tests

```sh
npm test
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m unittest discover -s test -p 'test_*.py'
```

Node tests cover stats, linking, import validation, HTTP byte ranges, goal references, time-range handling, and the distinction between saved references and tracking results. Python tests cover coverage/proposal rules, geometric recovery, unrelated/ambiguous matches, temporal confirmation, and bounded drift.

## Project layout

```text
public/                     Browser interface and domain logic
server.mjs                  Local HTTP server, video streaming, clip export, scan jobs
server-utils.mjs            Range and request validation
analysis/suggest_local.py   Offline YOLO/proximity worker
analysis/goal_memory.py     Goal reference matching and reacquisition
analysis/proximity.py       Goal validation, coverage, and proposal grouping
analysis/track_local.py     Separate player-tracking experiment
analysis/benchmark_reacquire.py  Standalone goal-recovery benchmark
analysis/requirements-tracking.txt
test/                       Node and Python tests
```
