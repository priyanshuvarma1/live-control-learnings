# live-control-learnings

Interactive explanations of the [LiveControl](https://github.com/rutvikingle23/live-control)
microscope app — built as a single dependency-free static site
(plain HTML / CSS / JS, no build step).

**Live site:** https://priyanshuvarma1.github.io/live-control-learnings/

## Modules

### 🌐 Module 1 · Port Serving — how `localhost:8082` works
- Dissect the URL `http://localhost:8082` (scheme / host / port) and see who's talking to whom
- The three-step serving chain: `app.go` → `httpserver.go` → `web/embed.go` (`go:embed`)
- A step-by-step **request flow simulator** — every hop from `GET /` to the login page
- A replayable **login → live-view sequence** over the `/ws` WebSocket (auth, SDP offer/answer, trickle ICE, `connected`)
- The animated **video pipeline**: Pylon grab → frame pacing → swscale → libx264 → RTP/SRTP → `<video>`

### 🐧 Module 2 · Linux Setup — miniopencv, Docker & the .deb
- Why the project replaced gocv/apt OpenCV (11 modules) with a hand-written wrapper over 4 modules
- A clickable **cmake flag explorer** — every flag and its rationale
- The **Docker build image** as an explorable layer stack
- A 7-step **Debian package walkthrough** with a live package tree
- The **udev rules** that grant camera + stage-serial access (with/without toggle)
- Runtime dependency table for the target machine

### 📷 Module 3 · Camera → Live View — the full frame journey
- A **clickable flowchart** of the whole pipeline at a glance (acquisition → processing → transport → playback, with the one-camera/two-consumers split)
- An **11-step walkthrough**: camera detection (CilikaCam / Basler / emulator), open & configure, stream grabber with 5 buffers, RetrieveFrame (copy → BGR8→RGBA → requeue), shared preview+stream, frame pacing, swscale YUV420P, libx264 encoding, WriteSample packaging, RTP/SRTP transport, browser playback
- Every step answers **"why is this step here — why can't you just pass the previous step's output along?"**
- **Plain-words analogies** (2–3 lines) for each step, repeatable to anyone
- **~35 clickable technical terms** (cgo, Pylon, stride, GOP, RTP, SRTP, jitter buffer…) with pop-up explanations, plus a searchable glossary
- An interactive **bandwidth reality-check calculator** — why encoding is non-negotiable (raw ~2 Gbps vs 2 Mbps encoded)

## Structure

```
├── index.html      # all three modules (sections + widget containers)
├── css/style.css   # dark "lab console" theme
└── js/
    ├── app.js      # shell: tabs, sidebar, mini syntax highlighter
    ├── port.js     # Module 1 widgets
    ├── linux.js    # Module 2 widgets
    └── camera.js   # Module 3 widgets + glossary/tooltip system
```

## Running locally

Any static file server works:

```bash
python3 -m http.server 8000
# → http://localhost:8000
```

## Editing

All widget content (flow steps, chat messages, pipeline stages, cmake flags,
docker layers, deb steps, udev devices, the 11 camera steps, glossary entries)
lives as plain JS data arrays at the top of each widget in `js/port.js`,
`js/linux.js` and `js/camera.js` — edit the data, reload, done.
