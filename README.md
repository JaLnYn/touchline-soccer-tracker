# Touchline

Upload a soccer video, select a short segment, and get AI event suggestions with timestamps and evidence. Review scoring plays, passes, corners, and possible fouls in one place. Run it on your computer or deploy the included container. Manual tagging and local YOLO scans need no API key; optional Astra video analysis uploads a selected short clip to OpenAI and uses paid API credits.

[Try the live demo](https://touchline-soccer-tracker-production.up.railway.app) · Bring your own OpenAI API key.

**This is a review prototype, not live tracking or verified automatic match statistics.** Drawing a goal box saves a reference image. **Find moments** processes a selected video range; playback then displays saved detections. Goals, assists, corners, and fouls enter the statistics only after human review.

## Demo

[![Watch the Touchline demo: upload a clip, analyze it, and review player contributions](docs/demo-preview.jpg)](https://github.com/JaLnYn/touchline-soccer-tracker/blob/main/docs/demo.mp4)

[Watch the demo](https://github.com/JaLnYn/touchline-soccer-tracker/blob/main/docs/demo.mp4) · 72 seconds · silent MP4 · 1.9 MB.

## Features

- Video picker and drag-and-drop upload, clip preview, and timestamped AI results.
- Local video playback with seeking, playback speed, and keyboard shortcuts.
- Goal A / Goal B reference selection, including multiple views of each goal.
- YOLO ball detection and appearance-based goal reacquisition after camera changes.
- Near-goal suggestions with replay, classification, dismissal, and coverage reporting.
- Goals, assists, fouls, per-player totals, and corner-to-goal conversion.
- Editable event timeline, deletion with undo, and MP4/ZIP short-clip export.
- Browser-local saving, JSON backup/restore, and CSV export.
- Responsive desktop and mobile layouts.

## Quick start

Requires **Node.js 20.12+**, **Git**, a local video, and **FFmpeg** (including `ffprobe`) for video validation and clip processing; exporting multiple clips requires `zip`. The Node application uses built-in modules; there are no npm dependencies to install.

On macOS, with [Homebrew](https://brew.sh/) installed:

```sh
brew install node ffmpeg python@3.12
node --version
ffmpeg -version
python3.12 --version
```

Python is needed only for the optional detector. On Linux, install equivalent tools using your distribution's package manager; the commands below assume macOS or a Unix-style shell.

```sh
git clone https://github.com/JaLnYn/touchline-soccer-tracker.git
cd touchline-soccer-tracker
npm start
```

Open **http://127.0.0.1:5173**. The server binds only to the local loopback interface.

Click **Choose video**, or drop an MP4, MOV, or WebM onto the upload area. MP4/H.264 is recommended for browser compatibility. Local uploads default to an 8 GB limit; the deployment image defaults to 250 MB. They are streamed to a temporary server directory, not held entirely in memory. The temporary directory is removed when the server stops normally. There is no saved-recordings list or automatic restore; choose a file each time you open the app. A forced process kill may leave temporary files in the operating system's temp directory.

Use `PORT=5174 npm start` if port 5173 is occupied. Recordings, model weights, generated analysis, and computer-specific settings are not included in this repository.

## Deploy quickly on Railway

The repository includes a Dockerfile with Node and FFmpeg. [Railway detects the Dockerfile automatically](https://docs.railway.com/builds/dockerfiles).

1. In [Railway](https://railway.com/new), create a project from this GitHub repository: `JaLnYn/touchline-soccer-tracker`.
2. Deploy the service using the included Dockerfile. Start with one replica and at least 1 GB RAM for video processing.
3. Leave `OPENAI_API_KEY` unset for a public bring-your-own-key demo. Visitors are prompted when they click Analyze. If you supply a server key, visitors use its API billing by default; the app has no account/paywall system.
4. Set the service health-check path to `/health`. Under **Settings → Networking → Public Networking**, click **Generate Domain** to get an [HTTPS address](https://docs.railway.com/networking/public-networking).

The container binds `0.0.0.0`, uses the platform's `PORT`, and handles the HTTPS proxy. Optional `PUBLIC_ORIGIN=https://your-domain` explicitly pins the permitted site origin. Defaults are 250 MB per upload, 512 MB temporary video storage, and one analysis at a time. Override `MAX_UPLOAD_MB` or `MAX_STORAGE_MB` if your hosting resources support more. The local Python/YOLO scanner is omitted from this deployment image; GPT video analysis, review, and clip exports work without it.

Uploaded videos and results are separated by an HttpOnly browser-session cookie. Uploads expire after an hour without access (cleanup waits for active processing); restarting/redeploying loses temporary uploads. Run one replica for this prototype because uploads and job state are held on that instance. Download reports to keep them. The image build allowlist excludes `.env`, recordings, model weights, and local caches.

To test the same image locally:

```sh
docker build -t touchline .
docker run --rm -p 127.0.0.1:8080:8080 touchline
```

Open `http://localhost:8080`, choose a clip, and enter your OpenAI key when prompted. Keys entered in the popup stay in tab memory and are sent to this server only with analysis requests. They are not stored in localStorage, cookies, or server files; refreshing forgets them. Hosted key entry requires HTTPS (localhost is allowed for testing). A visitor key can also override a configured server key for that tab. **API key → Forget this key** removes it from memory.

## Analyze a short clip with GPT-6.3 Astra

This option sends a real video clip to the [OpenAI video-understanding API](https://developers.openai.com/api/docs/guides/tools-video-understanding). No Python, YOLO, goal boxes, or GPU are required. You need FFmpeg/ffprobe, an OpenAI API key, access to `gpt-6.3-astra`, and API billing/credits. API usage is billed separately from ChatGPT.

1. Either enter your key through the app’s **API key** popup, or copy `.env.example` to `.env` and add a server key locally. A server key avoids the popup; a visitor key overrides it for that tab. Never commit keys to Git.
2. Restart `npm start`, open the app, and use **Choose video** or drag and drop your recording.
3. Videos up to 30 seconds default to the whole clip (rounded down to whole seconds). For longer recordings, choose a start/end using the player clock, up to **30 seconds**, or use **Start at playhead**. Use **Preview selected clip** to check the segment before paying for analysis.
4. Expand **Add team colors or a player** to describe home/away shirt colors and any player of interest. Example: `Home wears black; away wears light blue; focus on black #4`. Leave identities unknown when unclear.
5. Click **Analyze [N]-second clip**. This action uploads that segment and incurs API charges. The app keeps source resolution/frame rate and limits uploads to 100 MB.
6. Review **Player contributions** for credits such as `#31: +1 assist` and `#9: +1 goal`, then replay the supporting plays. Scorers, assisters, passers, and receivers are grouped only when a jersey number or supplied name identifies them. Vague descriptions remain unattributed; matching jersey numbers on opposing teams stay separate. These are AI suggestions for this clip, not verified season totals. The downloadable report includes player contributions.
7. Review timestamped suggestions for passes, goals, corners, and possible fouls. Goal entries can include an assister and a possible corner link. **Review & save** opens the existing tagging form for goals/corners/fouls; choose the team and verify before saving. Link the reviewed corner in the goal form when appropriate.

```sh
cp .env.example .env
# Edit .env locally, then:
npm start
```

The server can read `OPENAI_API_KEY` from `.env` or its environment and never sends that server key to the browser. Alternatively, the popup keeps a visitor key in tab memory and sends it only with the analysis request; the server never stores that key. One button action trims the segment, uploads it via the Files API, makes one Responses API analysis request with native `video_read`, and attempts to delete the uploaded file in a cleanup step. Cleanup failure is shown on returned results; check OpenAI Files if needed. Canceling or timing out can still incur API charges. There are no automatic paid retries.

The current file and AI results are available during the running app session. Refreshing starts a new file-selection flow. Use **Download report** to keep JSON, including token usage. No upload catalog is saved. Passes remain in the AI report; they do not enter the current confirmed-stat cards. Goals, assists, corners, and fouls only count after you review and save their tags. A short clip cannot establish full-match totals or a full-match corner conversion rate; unseen play remains unknown. Review player descriptions, approximate times, and all decisions before using results in college support material.

## Enable the local detector

Manual tagging and playback work without Python. Near-goal scans additionally require **Python 3.12**, the Python dependencies, and YOLO11n weights. The following setup was tested on Apple Silicon macOS with Node 24; commands assume a Unix-style virtual environment.

```sh
python3.12 -m venv .venv
.venv/bin/pip install -r analysis/requirements-tracking.txt
mkdir -p .cache/models
curl -L --fail https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt -o .cache/models/yolo11n.pt
```

Start the app with `npm start` after setup, or restart it if it is already running. The worker uses `.venv/bin/python` automatically; activating the virtual environment is unnecessary. The weights must be at `.cache/models/yolo11n.pt`.

Scans run on your CPU and have **no API charges**. A GPU, API key, and hosted service are not required. Processing time depends on your machine and scan length; start with a 30–60 second range. Dependencies and model weights retain their respective upstream licenses.

## Use the optional local scanner

Open **Local YOLO scanner** below the main results. The video you selected above is also used by this scanner.

1. **Choose a video.** Upload your recording through the main file picker.
2. **Show each goal once.** Pause with a goal mouth visible, click its **Mark in video** button, and draw around the posts and crossbar. Mark the other end as Goal B when it is visible. Keep A and B tied to the same physical ends, rather than teams. A second goal is optional.
3. **Choose a range using the video player's clock.** For a five-minute clip, `0:01` to `4:49` means that portion of the clip. Scan ranges are limited to ten minutes. The helper text shows equivalent original-recording timestamps when a clip has an offset.
4. **Click Find moments and wait.** This starts the local CPU worker. Drawing or pressing Play does not start tracking. Reference images can be before or after the selected scan range, provided they belong to the same recording.
5. **Review the results.** Replay suggestions and recovery timestamps, then classify an event or dismiss it. Dashed amber boxes are reference selections; solid boxes are detections from the completed scan. The player warns when your current marks differ from the saved result.
6. **Improve difficult views when needed.** The detector keeps searching after losing a goal. Extra reference views can help with different zoom, angle, or occlusion. The results distinguish located goal time from unmatched intervals.

For manual tags, expand **Confirmed stats & saved tags**, then **Open manual tagging** or use **G** (goal), **C** (corner), and **F** (foul). **Space** plays/pauses; **left/right arrows** seek five seconds. Toolbar buttons seek ten seconds. Shortcuts are disabled in forms.

Goal and foul tags accept player names or jersey numbers. A goal can have one assister and can link to an earlier corner for the same team. Click a timeline timestamp to replay the event; use its download icon to export up to ten seconds before and after it.

## Export short clips

Click **Export short clips** below the video, or **Export clip** on a near-goal suggestion. Choose:

- **Near-goal suggestions** from the last completed scan.
- **Ball-detection samples**, grouped from nearby frames with candidate ball detections.
- **Tagged events** you have reviewed.
- **Current playhead**, useful for capturing cases where the ball was missed. This works without running a scan.

Choose 5, 10, 15, 20, or 30 seconds and select up to 12 clips. Compact exports use up to 720p at 15 fps for smaller uploads; Source detail retains source resolution and frame rate with H.264 re-encoding. A single clip downloads as MP4. Multiple clips download as a ZIP with a `clips.json` timestamp manifest; this additionally requires the `zip` command on PATH (available by default on macOS).

Exports contain source footage without burned-in detector boxes. Separate ball samples can overlap; select the moments you want to share. Exports run locally, can be canceled, and do not add or confirm any event tags.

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

Events, goal references, scan ranges, dismissals, and playback position use browser localStorage during review, scoped by a unique upload ID. Each newly chosen file gets a new ID, so export your data before refreshing or changing files. Export JSON for a backup; import restores events and, when present, goal setup. CSV is intended for spreadsheets. Clearing browser data, switching browsers/origins, or private browsing can isolate or remove saved data.

The server streams the selected local video and app assets. The optional AI endpoint uploads selected short clips to OpenAI; local YOLO scans do not upload footage. Clip exports use temporary files removed after export. The optional Google Fonts stylesheet makes a font request; system-font fallbacks work offline.

## Troubleshooting

- **Video will not load:** choose an MP4/H.264 video and check FFmpeg/ffprobe is installed. Refreshing requires choosing the file again. A failed upload leaves the current selection unchanged.
- **Port 5173 is busy:** stop the previous server with Ctrl+C, or run `PORT=5174 npm start` and open that port.
- **Local YOLO setup is missing:** complete the detector setup above from the project directory. Both `.venv/bin/python` and `.cache/models/yolo11n.pt` must exist.
- **Clip export fails:** check `ffmpeg -version`, `ffprobe -version`, and, for bundles, `zip -v`. Keep the server terminal open to see errors.
- **Goal boxes disappear or the ball is missed:** the system only draws saved detections where a scan found a match. Add reference views and scan again. A tiny, blurred, or hidden ball may remain undetected; export a source-detail clip for inspection.
- **No near-goal suggestions:** check the tracked-time coverage. Missing coverage is unknown activity; manually tag events you can verify.

## Alternate tracking project

[keith-anguzu/soccer-video-tracking](https://github.com/keith-anguzu/soccer-video-tracking) is a separate project worth exploring for **player tracking, jersey-color team grouping, movement summaries, and experimental ball/possession analysis**. Its setup instructions are in [its README](https://github.com/keith-anguzu/soccer-video-tracking#readme).

It is **not integrated into Touchline**, and we have not tested it on this project's footage. Its default model is also YOLO11n; filtering ball jumps does not recover balls the detector misses. Its pitch-distance calibration assumes a fixed camera view, which needs adaptation for Veo exports that pan or zoom. It does not provide automatic goal, assist, corner, or foul classification.

A useful next experiment is to export the same short clip from Touchline and compare its player and ball tracking before considering integration.

## Tests

```sh
npm test
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m unittest discover -s test -p 'test_*.py'
```

Node tests cover stats, linking, import validation, HTTP byte ranges, goal references, time-range handling, and the distinction between saved references and tracking results. Python tests cover coverage/proposal rules, geometric recovery, unrelated/ambiguous matches, temporal confirmation, and bounded drift.

## Project layout

```text
public/                     Browser interface and domain logic
ai-analysis.mjs             Astra video upload, structured events, and cleanup
clip-bundle.mjs             Bounded MP4/ZIP exports
media-upload.mjs            Streaming local upload and video validation
hosting.mjs                 HTTPS origin handling, upload sessions, visitor keys
Dockerfile                  Node/FFmpeg deployment image
server.mjs                  HTTP server, video streaming, clip export, scan jobs
server-utils.mjs            Range and request validation
analysis/suggest_local.py   Offline YOLO/proximity worker
analysis/goal_memory.py     Goal reference matching and reacquisition
analysis/proximity.py       Goal validation, coverage, and proposal grouping
analysis/track_local.py     Separate player-tracking experiment
analysis/benchmark_reacquire.py  Standalone goal-recovery benchmark
analysis/requirements-tracking.txt
test/                       Node and Python tests
```
