/* ============================================================
   camera.js — Module 3 · Camera → Live View
   3.1 clickable flowchart        3.2 step-by-step walkthrough
   3.3 bandwidth reality check    3.4 glossary with popovers
   ============================================================ */

(function () {
  "use strict";

  /* ============================================================
     GLOSSARY — every technical name, click-to-reveal
     ============================================================ */

  var GLOSSARY = {
    cgo: {
      title: "cgo",
      def: "The Go tool that lets Go code call C libraries directly. The camera SDKs (Pylon, Cilika) and FFmpeg are C libraries, so cgo is the bridge: at build time it compiles the C glue, at runtime both worlds share raw memory. You see it as the <code>import \u201cC\u201d</code> block at the top of <code>basler/camera.go</code> and <code>h264encoder.go</code>."
    },
    sdk: {
      title: "SDK (Software Development Kit)",
      def: "The vendor\u2019s library that knows how to talk to its own hardware. You cannot open a Basler camera with plain Go — you go through Pylon; you cannot open a CilikaCam without <code>libcilikacamerakit</code>. The SDK handles discovery, configuration and the low-level transfer protocol."
    },
    pylon: {
      title: "Pylon",
      def: "Basler\u2019s camera SDK. Provides device discovery (<code>PylonEnumerateDevices</code>), opening, feature control (exposure, frame rate, pixel format) and the whole streaming / stream-grabber machinery used in <code>internal/camera/basler/</code>."
    },
    emulator: {
      title: "Camera emulator",
      def: "Pylon can <em>simulate</em> a camera producing synthetic frames when no real one is attached — enabled here by setting <code>PYLON_CAMEMU=1</code> before <code>PylonInitialize()</code>. This is why the app still shows a live feed on a developer PC with no hardware."
    },
    interface: {
      title: "interface (Go)",
      def: "A set of method signatures. <code>camera.Camera</code> is one: <code>Connect / StartGrabbing / RetrieveFrame / StopGrabbing \u2026</code> — so the Cilika and Basler backends are interchangeable, and the rest of the app never asks \u201cwhich camera is this?\u201d. Compile-time checks (<code>var _ Camera = (*basler.Camera)(nil)</code>) make a backend that forgets a method fail the <em>build</em>, not the hospital."
    },
    pixfmt: {
      title: "pixel format (BGR8 / Mono8 / RGBA)",
      def: "The agreement on how a pixel\u2019s bytes are laid out: how many bytes per pixel and in which order. <b>BGR8</b>: 3 bytes, blue-green-red (camera-land order). <b>Mono8</b>: 1 byte grayscale. <b>RGBA</b>: 4 bytes red-green-blue-alpha (what Go\u2019s image library and screens expect). The camera and every consumer must agree on this <em>before</em> frames flow."
    },
    yuv: {
      title: "YUV420P",
      def: "A color format that stores brightness (Y) at full resolution and color (U, V) at quarter resolution each — 12 bits per pixel instead of RGBA\u2019s 32. It exploits human vision: our eyes are packed with brightness receptors, so color detail can be thrown away with no visible loss. It is also the native input format of every H.264 encoder."
    },
    stride: {
      title: "stride (linesize)",
      def: "Bytes in one image row, <em>including padding</em>. Hardware aligns rows (often to multiples of 4 or 16 bytes), so a row can be longer than width \u00d7 bytes-per-pixel. Code must read rows by stride or every row after the first is misaligned garbage. That is why <code>RetrieveFrame</code> and the encoder both track it."
    },
    grabber: {
      title: "stream grabber",
      def: "Pylon\u2019s streaming engine. It owns the buffers, moves completed frames from the camera into memory in the background (on the SDK\u2019s own thread) and rings a \u201cwait object\u201d bell when one is ready. Your code never copies frames off the wire — the grabber does."
    },
    buffer: {
      title: "buffer",
      def: "A pre-allocated block of memory that receives one frame. Buffers are allocated at payload size, registered with the grabber and queued; the camera fills them; your code retrieves one, copies the bytes out and requeues the buffer so the camera can reuse it — a revolving set of trays."
    },
    payload: {
      title: "payload size",
      def: "The maximum size in bytes of one frame, computed by the SDK from resolution, pixel format and row padding. It decides how big each buffer must be — guessed too small and frames get truncated; guessed too big and memory is wasted."
    },
    acquisition: {
      title: "acquisition",
      def: "The camera\u2019s act of capturing frames. <code>AcquisitionMode = Continuous</code> means the camera free-runs at its own pace without being asked for each frame; <code>AcquisitionStart / AcquisitionStop</code> are the on/off switches. \u201cTriggered\u201d mode (ask-per-frame) exists too but would cap the frame rate at the command round-trip."
    },
    exposure: {
      title: "exposure",
      def: "How long the sensor collects light per frame — the brightness dial. <code>ExposureAuto = Continuous</code> makes the camera self-adjust like a phone camera, which matters because tissue slides swing between dark and bright fields."
    },
    fps: {
      title: "fps (frames per second)",
      def: "How many images per second. LiveControl targets 30 — fast enough that motion looks continuous to a human, slow enough that the data rate and encoding stay manageable."
    },
    mutex: {
      title: "mutex",
      def: "A lock that lets only one goroutine run a section of code at a time. The camera object is shared by the GUI loop and the streaming loop; the mutex inside every backend serializes their SDK calls so two threads never grab frames from the C library simultaneously (which would corrupt its state)."
    },
    goroutine: {
      title: "goroutine",
      def: "Go\u2019s lightweight thread. The app runs the UI, the camera loop, the encoder, the WebSocket server and every stage command <em>concurrently</em> in goroutines without manual thread management — that is why a multi-second stage move never freezes the video."
    },
    pacing: {
      title: "frame pacing",
      def: "Deliberately <em>dropping</em> frames that arrive faster than the encoder\u2019s fixed 30 fps timeline. Feeding every arriving frame would grow an encode queue and latency would climb forever; in a live view a stale frame is worthless — a fresh one is right behind it."
    },
    swscale: {
      title: "swscale",
      def: "FFmpeg\u2019s pixel-format converter (<code>libswscale</code>). Fast, SIMD-optimized C code that turns RGBA or GRAY8 into YUV420P. Linked directly from Go via cgo in <code>h264encoder.go</code>."
    },
    x264: {
      title: "libx264",
      def: "The open-source H.264 video encoder — the same engine behind \u201c<code>ffmpeg -c:v libx264</code>\u201d. Turns raw frames into compressed video. Configured here for <em>ultrafast</em> (cheapest computation per frame) and <em>zerolatency</em> (no lookahead buffering), because every millisecond of encoder delay is added to what the doctor sees."
    },
    h264: {
      title: "H.264 (AVC)",
      def: "The video compression standard that every browser and device can decode. Defines keyframes (complete pictures), motion-predicted delta frames, and the bitstream format that RTP carries. Chosen here precisely because it needs zero installation on the doctor\u2019s side."
    },
    keyframe: {
      title: "keyframe (IDR)",
      def: "A complete, self-contained picture — decodable without any previous frame. Delta frames only describe changes since the last frame, so a lost packet corrupts the picture until the next keyframe arrives. One keyframe per second (GOP = fps) bounds any network glitch to \u22641 second of visible damage."
    },
    gop: {
      title: "GOP (Group of Pictures)",
      def: "The span between two keyframes. <code>gop_size = fps</code> here means exactly one keyframe per second. Smaller GOP = faster recovery from loss but more bandwidth; larger GOP = the opposite."
    },
    bitrate: {
      title: "bitrate",
      def: "Compressed bytes per second — the quality/size dial of the encoder. LiveControl uses 2 Mbps: enough for a crisp microscope image, small enough for Wi-Fi. Compare it with the raw rate in the calculator above \u2014 that gap is what encoding buys."
    },
    au: {
      title: "access unit",
      def: "One complete encoded frame\u2019s worth of H.264 data (a keyframe or a delta frame). The encoder\u2019s <code>emit</code> callback delivers exactly one access unit at a time, and one <code>WriteSample</code> call pushes it into WebRTC."
    },
    pts: {
      title: "PTS (presentation timestamp)",
      def: "Which moment in the video timeline a frame belongs to. The encoder increments it by 1 per frame with a 1/30 s time base, so frame 60 is \u201csecond 2\u201d. Without PTS the player cannot know when to show each frame."
    },
    rtp: {
      title: "RTP (Real-time Transport Protocol)",
      def: "Wraps media chunks with a sequence number and a timestamp over UDP, so a receiver can reorder packets, detect loss and pace playback. Pion splits each H.264 access unit into ~1200-byte RTP packets — small enough to fit the network\u2019s MTU."
    },
    srtp: {
      title: "SRTP / DTLS",
      def: "DTLS is a TLS-style handshake performed over UDP; once both peers have keys from it, every RTP packet is sent as <b>SRTP</b> — encrypted and tamper-proof. WebRTC media always travels as SRTP; that is why the doctor\u2019s feed cannot be sniffed or altered on the hospital network."
    },
    webrtc: {
      title: "WebRTC",
      def: "The browser-standard stack for real-time peer-to-peer media: signaling, ICE connectivity, DTLS key exchange, RTP transport. It exists precisely for sub-second live video — an <code>&lt;img&gt;</code> refresh loop or HLS would add seconds of delay, which is useless when a stage is moving under the lens."
    },
    pion: {
      title: "pion/webrtc",
      def: "A WebRTC implementation written in pure Go — the server\u2019s side of the peer connection: SDP negotiation, ICE, DTLS, RTP packetization and the video track the encoder writes into. No C dependency, no browser needed on the instrument."
    },
    jitter: {
      title: "jitter buffer",
      def: "A small playback queue in the browser that absorbs network <em>jitter</em> — packets never arrive perfectly spaced. It holds a few dozen milliseconds of frames so a late packet still makes it in order; a tiny fixed delay traded for smooth playback."
    },
    hol: {
      title: "head-of-line blocking",
      def: "TCP\u2019s property that one lost packet stalls <em>all</em> data behind it until it is retransmitted. Fatal for live video: a 50 ms stall becomes a growing backlog. That is why video rides UDP/RTP, where loss is detected and <em>skipped</em> instead of blocking."
    },
    mtu: {
      title: "MTU",
      def: "Maximum transmission unit — the ~1500 bytes a network can carry in one packet. A single 1080p keyframe is tens of kilobytes, so it must be chopped into many packets; this is why RTP packetization exists."
    },
    latency: {
      title: "latency (glass-to-glass)",
      def: "The delay between reality (light hitting the sensor) and the viewer seeing it. Every choice in this pipeline — zerolatency encoding, dropped frames instead of queues, UDP instead of TCP — exists to keep this number small."
    },
    fyne: {
      title: "Fyne",
      def: "The Go GUI toolkit used for the technician\u2019s desktop window. Its canvas renders the live preview; <code>fyne.Do(...)</code> is how background goroutines safely hand work to the single UI thread."
    },
    fyneDo: {
      title: "fyne.Do",
      def: "Schedules a function onto Fyne\u2019s UI thread. UI toolkits may only be touched from one thread; the camera loop runs elsewhere, so every preview update hops through <code>fyne.Do</code> — the UI never freezes and never corrupts."
    },
    emulation: {
      title: "pull mode",
      def: "The CilikaCam stream is started with a nil callback: frames are not pushed to your code — they are fetched on demand in <code>RetrieveFrame</code>. Same idea as Pylon\u2019s queued buffers: the producer fills, the consumer pulls when ready."
    }
  };

  /* ============================================================
     TERMIFY — {{id|text}} markers → clickable term buttons
     ============================================================ */

  function termify(html) {
    return String(html).replace(/\{\{([^|}]+)\|([^}]+)\}\}/g, function (_, id, text) {
      return '<button type="button" class="term" data-term="' + id.trim() + '">' +
        LC.esc(text.trim()) + "</button>";
    });
  }

  var pop = LC.el("div", "term-pop");
  pop.style.display = "none";
  document.body.appendChild(pop);
  var popFor = null;

  function closePop() {
    pop.style.display = "none";
    popFor = null;
  }

  function openPop(btn) {
    var g = GLOSSARY[btn.getAttribute("data-term")];
    if (!g) return;
    pop.innerHTML = "<h5>" + LC.esc(g.title) + "</h5><p>" + g.def + "</p>";
    pop.style.display = "block";
    pop.style.left = "-9999px";
    pop.style.top = "0px";

    var r = btn.getBoundingClientRect();
    var pw = pop.offsetWidth;
    var ph = pop.offsetHeight;
    var left = Math.max(10, Math.min(r.left, window.innerWidth - pw - 10));
    var top = r.bottom + 8;
    if (top + ph > window.innerHeight - 10) {
      top = Math.max(10, r.top - ph - 8);
    }
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    popFor = btn;
  }

  document.addEventListener("click", function (e) {
    if (pop.style.display === "none") return;
    if (pop.contains(e.target)) return;
    var t = e.target && e.target.closest ? e.target.closest(".term") : null;
    if (t) return; /* the term's own handler manages it */
    closePop();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closePop();
  });

  window.addEventListener("scroll", closePop, true);

  function attachTerms(root) {
    LC.$$(".term", root).forEach(function (btn) {
      if (btn.getAttribute("data-bound")) return;
      btn.setAttribute("data-bound", "1");
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (popFor === btn) closePop();
        else openPop(btn);
      });
    });
  }

  /* ============================================================
     3.1 — FLOWCHART
     ============================================================ */

  var FC_MAIN = [
    { step: 1, group: "blue", name: "Detect the camera", sub: "CilikaCam? Basler? emulator?" },
    { step: 2, group: "blue", name: "Open & configure", sub: "pixel format \u00b7 30 fps \u00b7 auto exposure" },
    { step: 3, group: "blue", name: "Stream grabber + 5 buffers", sub: "camera free-runs in the background" },
    { step: 4, group: "blue", name: "RetrieveFrame loop", sub: "wait \u2192 copy \u2192 convert \u2192 requeue" }
  ];

  var FC_LOCAL = { step: 5, group: "blue", name: "Local preview", sub: "Fyne canvas \u00b7 fyne.Do to the UI thread" };

  var FC_REMOTE = [
    { step: 6, group: "amber", name: "Frame pacing", sub: "drop frames faster than 27 fps" },
    { step: 7, group: "amber", name: "swscale \u2192 YUV420P", sub: "full-res brightness, quarter-res color" },
    { step: 8, group: "amber", name: "libx264 encode", sub: "2 Mbps H.264 \u00b7 keyframe / second" }
  ];

  var FC_TAIL = [
    { step: 9, group: "teal", name: "WriteSample + duration", sub: "one access unit \u2192 the pion track" },
    { step: 10, group: "teal", name: "RTP over SRTP", sub: "numbered envelopes, sealed & couriered" },
    { step: 11, group: "green", name: "Browser <video>", sub: "reassemble \u2192 jitter buffer \u2192 play" }
  ];

  function nodeEl(n) {
    var el = LC.el("div", "fc-node g-" + n.group,
      '<span class="fc-num">' + n.step + "</span>" +
      '<div><div class="fc-name">' + LC.esc(n.name) + "</div>" +
      '<div class="fc-sub">' + LC.esc(n.sub) + "</div></div>");
    el.addEventListener("click", function () { gotoStep(n.step); });
    return el;
  }

  function arrow() { return LC.el("div", "fc-arrow", "\u25bc"); }

  function gotoStep(n) {
    var card = LC.$("#c-step-" + n);
    if (!card) return;
    card.classList.add("open");
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  var fcRoot = LC.$("#flowChart");
  if (fcRoot) {
    var chart = LC.el("div", "fc");

    var legend = LC.el("div", "fc-legend",
      '<span><i class="ldot" style="background:var(--blue)"></i>acquisition</span>' +
      '<span><i class="ldot" style="background:var(--amber)"></i>processing</span>' +
      '<span><i class="ldot" style="background:var(--teal)"></i>transport</span>' +
      '<span><i class="ldot" style="background:var(--green)"></i>playback</span>');
    chart.appendChild(legend);

    FC_MAIN.forEach(function (n) {
      chart.appendChild(nodeEl(n));
      chart.appendChild(arrow());
    });

    var split = LC.el("div", "fc-split");
    var leftLane = LC.el("div", "fc-lane");
    leftLane.appendChild(LC.el("div", "fc-lane-label", "step 5 \u2014 one camera, two consumers"));
    leftLane.appendChild(nodeEl(FC_LOCAL));
    var rightLane = LC.el("div", "fc-lane");
    rightLane.appendChild(LC.el("div", "fc-lane-label", "the remote stream"));
    FC_REMOTE.forEach(function (n, i) {
      if (i > 0) rightLane.appendChild(arrow());
      rightLane.appendChild(nodeEl(n));
    });
    split.appendChild(leftLane);
    split.appendChild(rightLane);
    chart.appendChild(split);
    chart.appendChild(arrow());

    FC_TAIL.forEach(function (n) {
      chart.appendChild(nodeEl(n));
      if (n !== FC_TAIL[FC_TAIL.length - 1]) chart.appendChild(arrow());
    });

    var hint = LC.el("p", "fc-hint", "\u261d click any box to jump to its detailed step");
    fcRoot.appendChild(chart);
    fcRoot.appendChild(hint);
  }

  /* ============================================================
     3.2 — STEP-BY-STEP WALKTHROUGH
     ============================================================ */

  var CAM_STEPS = [
    {
      step: 1,
      title: "Camera detection — who is plugged in?",
      file: "internal/camera/manager.go",
      what: "The moment the app starts, <code>app.Run()</code> calls <code>camera.Detect()</code>. It first asks the {{sdk|CilikaCam SDK}} \u201cany cameras?\u201d (<code>cilika_list</code>). If at least one answers, the CilikaCam backend is used. Otherwise <code>basler.New()</code> initializes {{pylon|the Pylon SDK}} — and if no physical Basler is present, Pylon\u2019s {{emulator|camera emulator}} still enumerates as a device, so the pipeline never runs dry. Whichever wins, the rest of the app only ever sees the {{interface|Camera interface}}: <code>Connect / StartGrabbing / RetrieveFrame / \u2026</code>",
      code: "func Detect() (Camera, error) {\n    if cilikacam.IsAvailable() {\n        cam, err := cilikacam.New()\n        log.Println(\"camera backend: cilikacam\")\n        return cam, nil\n    }\n    cam, err := basler.New()\n    log.Println(\"camera backend: Basler\")\n    return cam, nil\n}\n\n// one contract, every backend must fulfil it\ntype Camera interface {\n    Connect() error\n    StartGrabbing() error\n    RetrieveFrame() (image.Image, error)\n    StopGrabbing() error\n}",
      why: "Two camera families exist, one app must serve both. Without this step every consumer — GUI preview, autofocus scoring, the web stream — would need its own <code>if cilika \u2026 else if basler \u2026</code> and would break the day a third camera arrives. The interface plus compile-time checks turn \u201cwrong method name\u201d into a build error instead of a runtime crash in the lab. And the emulator fallback means a developer with no hardware still gets a fully working live feed.",
      libs: ["cilikacamerakit (C, cgo)", "Basler Pylon SDK (C, cgo)", "PYLON_CAMEMU emulator"],
      simple: "Like a hotel receptionist checking the guest list at check-in: if the VIP (CilikaCam) is on the list, welcome them specially; otherwise seat the regular guest (Basler); if nobody shows up at all, put a mannequin in the room (the emulator) so the staff can still practice. Either way everyone gets the same kind of room key — the app\u2019s code never changes."
    },
    {
      step: 2,
      title: "Open the camera & agree on the rules",
      file: "internal/camera/basler/camera.go — Connect()",
      what: "Pylon is initialized, devices are enumerated, the first camera is opened for both <em>control</em> and <em>streaming</em>. Then the contract for every future frame is negotiated: {{pixfmt|pixel format}} BGR8 (color, 3 bytes/pixel) with a fallback to Mono8 (grayscale, 1 byte) if the camera refuses color; the frame rate is enabled and set to 30 {{fps|fps}}; {{exposure|exposure}} goes to auto-continuous so the image self-adjusts to lighting; <code>ReverseY</code> corrects the sensor\u2019s mounting orientation.",
      code: "os.Setenv(\"PYLON_CAMEMU\", \"1\")\nC.PylonInitialize()\n\n// enumerate \u2192 create \u2192 open (control + stream)\nC.PylonEnumerateDevices(&deviceCount)\nC.PylonCreateDeviceByIndex(0, &c.device)\nC.PylonDeviceOpen(c.device, CONTROL | STREAM)\n\n// agree on the \"language\" of every future frame\nif err := c.setStringFeature(\"PixelFormat\", \"BGR8\"); err != nil {\n    c.setStringFeature(\"PixelFormat\", \"Mono8\") // color rejected\n}\nc.setFloatFeature(\"AcquisitionFrameRate\", 30.0)\nc.setStringFeature(\"ExposureAuto\", \"Continuous\")",
      why: "These settings must be fixed <em>before</em> frames flow, because the pixel format decides the byte layout that every downstream decoder assumption relies on — changing it mid-stream would garble every frame. The Mono8 fallback exists because not every camera model produces color; without it, a mono-only camera would fail to connect at all. Why not \u201cjust read whatever the camera sends\u201d? Because the copy loop in step 4 must know exactly how many bytes each pixel and each row occupy to decode anything.",
      libs: ["Basler Pylon SDK", "GenICam feature interface (PylonDeviceFeatureFromString)"],
      simple: "Before the camera says a single word, both sides agree on how words will be spelled: color or black-and-white, 30 photos per second, automatic brightness. It\u2019s like agreeing on a language before a phone call — you cannot swap languages mid-sentence without garbling the message."
    },
    {
      step: 3,
      title: "Continuous acquisition — the belt with 5 trays",
      file: "internal/camera/basler/capture.go — StartGrabbing()",
      what: "Twelve Pylon calls in sequence set up {{acquisition|continuous acquisition}}: mode \u2192 Continuous; open the {{grabber|stream grabber}}; read the {{payload|payload size}}; then allocate <strong>5 buffers</strong> of exactly one frame each, {{buffer|register and queue}} them all; start the stream engine; finally <code>AcquisitionStart</code>. From this moment the camera fills buffers in the background on the SDK\u2019s own thread — nobody has to ask it for a frame again.",
      code: "const streamBufferCount = 5\n\n// free-running capture, no per-frame asking\nPylonDeviceFeatureFromString(\"AcquisitionMode\", \"Continuous\")\n\n// the streaming engine + one frame's max size\nPylonDeviceGetStreamGrabber(0, &s.grabber)\nPylonStreamGrabberGetPayloadSize(\u2026, &s.payloadSize)\n\n// allocate 5 trays, hand them all to the belt\nfor i := 0; i < streamBufferCount; i++ {\n    buffer := C.malloc(s.payloadSize)\n    PylonStreamGrabberRegisterBuffer(s.grabber, buffer, \u2026)\n    PylonStreamGrabberQueueBuffer(s.grabber, handle, nil)\n}\n\nPylonStreamGrabberStartStreamingIfMandatory(s.grabber)\nPylonDeviceExecuteCommandFeature(\"AcquisitionStart\")",
      why: "The camera is a machine with its own clock. If the app had to request each frame and wait (\u201csoftware trigger\u201d), the frame rate would collapse to the round-trip time of control commands. Buffers also <em>decouple</em> producer from consumer: while the app processes frame N, the camera is already writing N+1\u2026N+4. Five buffers \u2248 167 ms of processing hiccup tolerance at 30 fps before frames drop. Why not one buffer? The instant the app holds it, the camera has nowhere to write — frames would be lost every time any consumer hesitated.",
      libs: ["Pylon stream grabber", "C stdlib malloc (via cgo)"],
      simple: "It\u2019s a sushi conveyor belt with five plates. The chef (camera) keeps placing plates; you pick one up, and the empty plate goes back on the belt. The chef never waits for you and you never rush the chef — even if you linger on a plate for a moment, the belt keeps moving and nothing spills."
    },
    {
      step: 4,
      title: "RetrieveFrame — wait, copy, translate, return the tray",
      file: "internal/camera/basler/capture.go — RetrieveFrame()",
      what: "The consumer loop calls <code>RetrieveFrame()</code>: it waits on the grabber\u2019s wait-object for up to 1 second, retrieves the completed buffer, validates it (status <code>Grabbed</code>, sane dimensions, size \u2264 payload), then <strong>copies</strong> the bytes into a Go-owned slice. Mono8 bytes map 1:1 into <code>image.Gray</code>; BGR8 is translated into <code>image.RGBA</code> — blue and red swapped, alpha filled in. Finally the camera buffer is <strong>requeued</strong> so the belt gets its tray back. The {{stride|stride}} (row length incl. padding) is tracked so no row is ever misread.",
      code: "// wait up to 1s for the belt to deliver a filled tray\nPylonWaitObjectWait(s.waitObject, 1000, &ready)\nPylonStreamGrabberRetrieveResult(s.grabber, &grabResult, &ready)\n\n// copy out \u2014 the tray must go back to the camera!\nbuffer := make([]byte, stride*height)\ncopy(buffer, source)\n\n// BGR8 \u2192 RGBA: swap the byte order, add opacity\nrgba.Pix[dst+0] = buffer[src+2] // R\nrgba.Pix[dst+1] = buffer[src+1] // G\nrgba.Pix[dst+2] = buffer[src]   // B\nrgba.Pix[dst+3] = 0xFF\n\n// put the tray back so acquisition never stalls\nPylonStreamGrabberQueueBuffer(s.grabber, grabResult.hBuffer, \u2026)",
      why: "Why copy instead of handing the C buffer straight to the encoder? The buffer belongs to the camera\u2019s pool — the moment your code holds it, the belt has one tray fewer; hold it too long and frames start dropping. The copy takes microseconds and frees the hardware instantly. Why translate BGR\u2192RGBA? Every Go consumer downstream — the {{fyne|Fyne}} canvas, <code>image</code> APIs, the encoder\u2019s input paths — speaks RGBA/Gray; cameras speak BGR for historical reasons. And why the 1-second timeout? A stalled camera must not hang the app forever — the stream loop treats a timeout as a transient blip, not a failure.",
      libs: ["Pylon wait objects", "Go image package (image.Gray / image.RGBA)"],
      simple: "You take the photo off the conveyor belt, make your own photocopy of it, and immediately put the tray back. The photocopy gets translated into the format screens understand — the camera speaks blue-green-red, the screen wants red-green-blue. If the belt is empty for a second you simply check again; you don\u2019t panic."
    },
    {
      step: 5,
      title: "One camera, two consumers — preview and stream",
      file: "internal/gui/dashboard.go + internal/streaming/camerasource.go",
      what: "Two independent {{goroutine|goroutines}} now drink from the same camera: the dashboard loop for the technician\u2019s preview, and the <code>CameraSource</code> loop for the doctor\u2019s stream. <code>StartGrabbing()</code> is <strong>idempotent</strong> — the second caller finds acquisition already running and does nothing. A {{mutex|mutex}} inside the camera serializes the actual SDK calls, and the GUI updates hop onto the UI thread through {{fyneDo|fyne.Do}}.",
      code: "// dashboard.go \u2014 the GUI's own loop\ncamera.StartGrabbing()\nfor {\n    frame, err := camera.RetrieveFrame()\n    fyne.Do(func() { canvas.Image = frame }) // hop to UI thread\n}\n\n// camerasource.go \u2014 the stream's loop\ncamera.StartGrabbing()\n// \u2192 idempotent inside the backend:\nif c.stream != nil { return nil } // already running \u2014 no restart",
      why: "Why not two acquisition sessions, one per consumer? A camera is an exclusive device — one stream grabber channel, one session; and the USB/GigE bandwidth is shared anyway. Worse, two independent loops would deliver frames from two different moments, so the technician\u2019s preview and the doctor\u2019s stream would silently disagree about what is under the lens. One acquisition, two consumers: consistent and half the bandwidth.",
      libs: ["Fyne (fyne.Do)", "sync.Mutex"],
      simple: "One water tap with a splitter: the technician\u2019s screen and the doctor\u2019s browser both drink from the same flowing stream, so they always see the same thing at (almost) the same moment. Nobody drills a second well just to fill a second bucket."
    },
    {
      step: 6,
      title: "Frame pacing — the bouncer at the door",
      file: "internal/streaming/camerasource.go — runCamera()",
      what: "The encoder produces a fixed 30 fps timeline, but cameras can free-run faster or deliver bursts. The loop enforces a minimum interval of 90% of 1/30 s: a frame that arrives sooner than that after the last encoded one is simply {{pacing|dropped}} — never queued, never encoded. On a healthy camera the 10% slack absorbs scheduler jitter without dropping anything.",
      code: "// drop frames arriving faster than the encoder's timeline\nminInterval := time.Second / 30 * 9 / 10\n\nif lastFrame.IsZero() || now.Sub(lastFrame) >= minInterval {\n    encodeH264Frame(encoder, pix, stride)\n    lastFrame = now\n}\n// else: frame skipped \u2014 real-time beats completeness",
      why: "Why not forward every frame to the encoder? Because the encoder consumes at a fixed rate; anything faster piles up in a queue, and queue depth <em>is</em> latency — it grows second by second and never drains by itself. After ten seconds of overload the doctor would be watching history while believing it is live. In microscopy a late frame has no value at all: a fresh one is right behind it. Dropping is not data loss here — it is latency protection.",
      libs: ["time (Go standard library)"],
      simple: "A bouncer at a club door lets people in at a steady rate. When a crowd arrives at once, the extras are turned away at the door instead of piling up inside — a club, like a live stream, only works while it is not overcrowded. A skipped frame is fine; a growing delay is not."
    },
    {
      step: 7,
      title: "swscale — seeing like a human (YUV420P)",
      file: "internal/streaming/h264encoder.go",
      what: "FFmpeg\u2019s {{swscale|swscale}} converts each frame from RGBA (or GRAY8) into {{yuv|YUV420P}}: one full-resolution brightness plane plus two quarter-resolution color planes. The camera\u2019s padded rows are consumed in place through the {{stride|linesize}} — the scaler reads rows by stride, so no bytes are copied for this step.",
      code: "// point FFmpeg straight at the camera bytes (padding included)\ne.srcFrame.data[0] = (*C.uint8_t)(src)\ne.srcFrame.linesize[0] = C.int(stride)\n\n// RGBA / GRAY8 \u2192 YUV420P\nC.sws_scale(e.swsCtx,\n    &e.srcFrame.data[0], &e.srcFrame.linesize[0],\n    0, height,\n    &e.dstFrame.data[0], &e.dstFrame.linesize[0])",
      why: "Why convert at all — why not feed RGBA to the encoder? Two reasons. First, human vision: eyes are dense with brightness receptors and sloppy about color, so storing color at quarter resolution is invisible — 12 bits per pixel instead of 32, a free 2.7\u00d7 data cut <em>before</em> any real compression. Second, YUV420P is the native diet of every {{h264|H.264}} encoder — feeding it RGBA would make the encoder do this conversion internally anyway, with less control. Skipping this step does not save work; it just moves it somewhere worse.",
      libs: ["libswscale (FFmpeg, cgo)"],
      simple: "You describe a painting by drawing its outlines in full detail but only scribbling the colors in roughly — people notice sharp edges far more than they notice blurry color. YUV does exactly that with video, and nobody watching can tell the difference. It\u2019s free quality-for-bytes."
    },
    {
      step: 8,
      title: "libx264 — the compression magic",
      file: "internal/streaming/h264encoder.go",
      what: "The YUV frame goes into {{x264|libx264}} (<code>avcodec_send_frame</code> \u2192 <code>avcodec_receive_packet</code>) and out comes one H.264 {{au|access unit}}. Configuration: {{bitrate|2 Mbps bitrate}}, {{gop|GOP = fps}} — one {{keyframe|keyframe}} every second — preset <em>ultrafast</em>, tune <em>zerolatency</em>. Each frame carries its {{pts|PTS}} so the timeline stays honest.",
      code: "codecCtx.bit_rate = 2000000     // 2 Mbps\ncodecCtx.gop_size  = fps        // keyframe every second\nsetOpt(\"preset\", \"ultrafast\")    // cheapest compute per frame\nsetOpt(\"tune\",  \"zerolatency\")   // no lookahead, no B-frames\n\nC.avcodec_send_frame(e.codecCtx, e.dstFrame)\nC.avcodec_receive_packet(e.codecCtx, e.packet) // \u2192 access unit",
      why: "This is the step that makes remote viewing <em>possible</em> — see the calculator below for the raw numbers: a 1080p feed at 30 fps is ~2 <em>gigabits</em> per second raw, more than an entire gigabit LAN; compressed it is 2 megabits, which Wi-Fi carries easily. Why a keyframe every second? Delta frames only describe changes, so a lost network packet corrupts the picture until the next complete one — one keyframe per second bounds the damage to \u22641 s of glitch. Why zerolatency/ultrafast? Every millisecond the encoder buffers or \u201cthinks ahead\u201d is added to what the doctor sees; this is a live microscope, not a movie download.",
      libs: ["libavcodec (FFmpeg, cgo)", "libx264"],
      simple: "Instead of sending every single photo of a film, you send the first photo and then little notes saying what changed — \u201cthe hand moved 2 cm left\u201d. And once a second you send a fresh complete photo, so if a note gets lost in the mail the receiver is never stuck with a wrong picture for long. The notes are tiny; that is how 2 gigabits become 2 megabits."
    },
    {
      step: 9,
      title: "Packaging — samples with a duration",
      file: "internal/streaming/webrtcsink.go",
      what: "The encoder\u2019s <code>emit</code> callback hands each access unit to the Broadcaster, which calls <code>track.WriteSample(media.Sample{Data, Duration: 1/30 s})</code> — the single entry point into WebRTC-land. The {{pion|pion}} track is H.264, packetization-mode 1, 90 kHz clock, created once per session when the first SDP offer arrives.",
      code: "duration := time.Second / 30\n\nb.Source.Run(ctx, func(h264Data []byte) error {\n    return track.WriteSample(media.Sample{\n        Data:     h264Data, // one access unit\n        Duration: duration, // RTP timestamps advance by this\n    })\n})",
      why: "Why not blast the encoded bytes straight into a socket? Because raw H.264 bytes are just a bitstream — no timestamps, no framing, nothing tells the receiver <em>when</em> to show each frame or at what speed. The Sample\u2019s duration is what advances the {{rtp|RTP}} timestamp (90 kHz clock) per frame; without it the player would render frames as fast as packets arrive — a 40-second video raced through in 10 seconds. Packaging is where \u201cvideo data\u201d becomes \u201cvideo with a schedule\u201d.",
      libs: ["pion/webrtc v4", "pion media.Sample"],
      simple: "Every film clip gets a label saying \u201cthis lasts 1/30 of a second\u201d, so the projector at the other end flips frames at exactly the right speed — a flipbook with page numbers and a metronome, instead of a stack of loose pages."
    },
    {
      step: 10,
      title: "Transport — RTP over SRTP",
      file: "internal/streaming/config.go + peerconnection.go",
      what: "Pion splits each access unit into ~1200-byte {{rtp|RTP packets}} — sequence number, timestamp, payload — and sends them over UDP. The connection was secured earlier by a DTLS handshake, so everything travels as {{srtp|SRTP}}: encrypted and tamper-proof. The doctor\u2019s browser negotiated all of this through the WebSocket signaling exchange of Module 1 \u00a71.4.",
      code: "// the track: H.264, 90 kHz clock, profile 42e01f\nwebrtc.NewTrackLocalStaticSample(\n    webrtc.RTPCodecCapability{\n        MimeType:  webrtc.MimeTypeH264,\n        ClockRate: 90000,\n        SDPFmtpLine: \"\u2026packetization-mode=1;profile-level-id=42e01f\",\n    }, \"video\", \"microscope\")\n\n// pion: access unit \u2192 ~1200-byte RTP packets \u2192 UDP \u2192 SRTP",
      why: "Why chop? The network\u2019s {{mtu|MTU}} is ~1500 bytes and a 1080p keyframe is tens of KB — one giant packet would simply be dropped by every router. Why UDP instead of TCP? TCP guarantees order by <em>blocking</em>: one lost packet stalls everything behind it ({{hol|head-of-line blocking}}) — for live video a 50 ms stall becomes a growing backlog and seconds of delay. UDP + sequence numbers lets the decoder detect loss and skip ahead. Why encrypt? The feed crosses the hospital network to a browser — without SRTP anyone on the wire could watch or tamper with the doctor\u2019s view.",
      libs: ["pion/webrtc v4 (RTP, DTLS, SRTP)", "UDP sockets"],
      simple: "The movie is chopped into numbered envelopes small enough for the mail slot. They travel by fast courier, not registered mail — the courier doesn\u2019t stop to collect signatures (that would stall the whole film); if one envelope is lost, the receiver just skips ahead to the next complete picture. And every envelope rides in a tamper-proof sealed bag."
    },
    {
      step: 11,
      title: "Playback — the browser\u2019s <video>",
      file: "web/js/webrtc.js",
      what: "<code>ontrack</code> sets <code>video.srcObject</code> to the incoming stream. The browser\u2019s built-in stack now does, on the doctor\u2019s machine: reassemble RTP packets by sequence number, decrypt SRTP, decode H.264 (hardware-accelerated where available), hold frames briefly in the {{jitter|jitter buffer}} to absorb uneven arrivals, and render. The \u201cplaying\u201d event finally hides the loading spinner.",
      code: "peerConnection.ontrack = function (event) {\n    video.srcObject = event.streams[0];\n    video.play();\n    video.addEventListener(\"playing\", hideStreamLoader, {\n        once: true\n    });\n};",
      why: "Why {{webrtc|WebRTC}} at all — why not refresh an <code>&lt;img&gt;</code> 30 times a second, or use HLS like YouTube? Because both of those add <em>seconds</em> of delay — the browser must buffer whole segments before playing. A live microscope where the stage moved three seconds ago is not live at all; the whole point is sub-second response while the doctor drives the stage. WebRTC also adapts to packet loss and is built into every modern browser — nothing to install on the doctor\u2019s PC, which is exactly what a hospital needs.",
      libs: ["Browser RTCPeerConnection", "Hardware H.264 decoders"],
      simple: "The doctor\u2019s browser is the projection room: it reassembles the numbered envelopes into a flipbook, waits one heartbeat so latecomers can still join, and then flips pages at exactly 30 per second. Everyone sees the same live show — no projector, no film, nothing to install."
    }
  ];

  var stepsRoot = LC.$("#camSteps");
  if (stepsRoot) {
    var controls = LC.el("div", "flow-controls");
    var openAll = LC.el("button", "btn", "\u25be Open all steps");
    var closeAll = LC.el("button", "btn", "\u25b8 Close all");
    controls.appendChild(openAll);
    controls.appendChild(closeAll);
    stepsRoot.appendChild(controls);

    var cards = [];
    CAM_STEPS.forEach(function (st) {
      var card = LC.el("div", "step-card");
      card.id = "c-step-" + st.step;

      var head = LC.el("button", "expand-head");
      head.innerHTML =
        '<span class="chain-step">' + st.step + "</span>" +
        '<span class="chain-title"><strong>' + LC.esc(st.title) + "</strong><small>" + LC.esc(st.file) + "</small></span>" +
        '<span class="chev">\u25be</span>';
      head.addEventListener("click", function () {
        card.classList.toggle("open");
      });
      card.appendChild(head);

      var body = LC.el("div", "expand-body");
      var inner = LC.el("div", "expand-inner");

      inner.appendChild(LC.el("p", "sw-what", termify(st.what)));

      var term = LC.el("div", "terminal");
      term.innerHTML =
        '<div class="terminal-bar"><span class="dot r"></span><span class="dot y"></span>' +
        '<span class="dot g"></span><span class="terminal-title">' + LC.esc(st.file) + "</span></div>";
      var pre = LC.el("pre");
      var codeEl = LC.el("code");
      codeEl.textContent = st.code;
      pre.appendChild(codeEl);
      term.appendChild(pre);
      inner.appendChild(term);

      inner.appendChild(LC.el("div", "why-box",
        "<strong>\ud83e\udd14 Why is this step here?</strong><p>" + termify(st.why) + "</p>"));

      var chips = LC.el("div", "lib-chips");
      st.libs.forEach(function (lib) {
        chips.appendChild(LC.el("span", "lib-chip", LC.esc(lib)));
      });
      inner.appendChild(chips);

      inner.appendChild(LC.el("div", "simple-box",
        "<strong>\ud83d\udcac In plain words</strong><p>" + termify(st.simple) + "</p>"));

      body.appendChild(inner);
      card.appendChild(body);
      stepsRoot.appendChild(card);
      cards.push(card);

      LC.highlight(codeEl);
      attachTerms(inner);
    });

    openAll.addEventListener("click", function () {
      cards.forEach(function (c) { c.classList.add("open"); });
    });
    closeAll.addEventListener("click", function () {
      cards.forEach(function (c) { c.classList.remove("open"); });
    });

    cards[0].classList.add("open");
  }

  /* ============================================================
     3.3 — BANDWIDTH REALITY CHECK
     ============================================================ */

  var RES = [
    { w: 1280, h: 960, label: "1280 \u00d7 960" },
    { w: 1920, h: 1080, label: "1920 \u00d7 1080" },
    { w: 2048, h: 1536, label: "2048 \u00d7 1536" },
    { w: 2592, h: 1944, label: "2592 \u00d7 1944" }
  ];

  var FMT = [
    { bpp: 1, label: "Mono8 \u00b7 1 B/px" },
    { bpp: 3, label: "BGR8 \u00b7 3 B/px" },
    { bpp: 4, label: "RGBA \u00b7 4 B/px" }
  ];

  var ENCODED_MBPS = 2;

  var bwRoot = LC.$("#bwCalc");
  if (bwRoot) {
    var bwState = { res: 1, fmt: 2, fps: 30 };

    var intro = LC.el("p", "bw-intro",
      "Step 7 + 8 exist because of one brutal fact. Pick the camera\u2019s resolution, pixel format and " +
      "frame rate, and watch what the raw byte stream would demand from the network \u2014 then compare " +
      "it with the 2 Mbps that actually leaves the machine after encoding.");

    var ctrls = LC.el("div", "bw-controls");

    var resBox = LC.el("div");
    resBox.appendChild(LC.el("label", null, "Resolution"));
    var resTgl = LC.el("div", "seg-toggle bw-seg");
    var resBtns = [];
    RES.forEach(function (r, i) {
      var b = LC.el("button", null, LC.esc(r.label));
      b.addEventListener("click", function () { bwState.res = i; render(); });
      resTgl.appendChild(b);
      resBtns.push(b);
    });
    resBox.appendChild(resTgl);

    var fmtBox = LC.el("div");
    fmtBox.appendChild(LC.el("label", null, "Pixel format"));
    var fmtTgl = LC.el("div", "seg-toggle bw-seg");
    var fmtBtns = [];
    FMT.forEach(function (f, i) {
      var b = LC.el("button", null, LC.esc(f.label));
      b.addEventListener("click", function () { bwState.fmt = i; render(); });
      fmtTgl.appendChild(b);
      fmtBtns.push(b);
    });
    fmtBox.appendChild(fmtTgl);

    var fpsBox = LC.el("div");
    fpsBox.appendChild(LC.el("label", null, "Frame rate — <span id=\u0027bwFpsVal\u0027>30</span> fps"));
    var slider = LC.el("input", "bw-slider");
    slider.type = "range";
    slider.min = "5";
    slider.max = "60";
    slider.step = "1";
    slider.value = "30";
    slider.addEventListener("input", function () {
      bwState.fps = parseInt(slider.value, 10);
      render();
    });
    fpsBox.appendChild(slider);

    ctrls.appendChild(resBox);
    ctrls.appendChild(fmtBox);
    ctrls.appendChild(fpsBox);

    var stats = LC.el("div", "bw-stats");
    var verdict = LC.el("div", "bw-verdict");
    var bars = LC.el("div", "bw-bars");

    bwRoot.appendChild(intro);
    bwRoot.appendChild(ctrls);
    bwRoot.appendChild(stats);
    bwRoot.appendChild(bars);
    bwRoot.appendChild(verdict);

    function fmtNum(n) {
      if (n >= 1000) return Math.round(n).toLocaleString();
      if (n >= 100) return Math.round(n).toString();
      return (Math.round(n * 10) / 10).toString();
    }

    function render() {
      var r = RES[bwState.res];
      var f = FMT[bwState.fmt];
      var bpf = r.w * r.h * f.bpp;
      var bps = bpf * bwState.fps;
      var mbs = bps / 1e6;
      var mbps = bps * 8 / 1e6;
      var red = mbps / ENCODED_MBPS;

      resBtns.forEach(function (b, i) { b.classList.toggle("active", i === bwState.res); });
      fmtBtns.forEach(function (b, i) { b.classList.toggle("active", i === bwState.fmt); });
      var fpsVal = LC.$("#bwFpsVal", bwRoot);
      if (fpsVal) fpsVal.textContent = String(bwState.fps);

      stats.innerHTML =
        '<div class="stat cold"><span class="v">' + fmtNum(mbs) + ' MB/s</span><span class="k">raw bytes</span></div>' +
        '<div class="stat hot"><span class="v">' + fmtNum(mbps) + ' Mbps</span><span class="k">raw network rate</span></div>' +
        '<div class="stat"><span class="v">2 Mbps</span><span class="k">after libx264</span></div>' +
        '<div class="stat hot"><span class="v">\u00d7' + Math.round(red).toLocaleString() + '</span><span class="k">reduction</span></div>';

      var encPct = Math.max(0.6, ENCODED_MBPS / mbps * 100);
      bars.innerHTML =
        '<div class="bw-bar"><div class="bw-bar-label"><span>raw \u00b7 ' + fmtNum(mbps) + ' Mbps</span></div>' +
        '<div class="bw-bar-track"><div class="bw-bar-fill raw" style="width:100%"></div></div></div>' +
        '<div class="bw-bar"><div class="bw-bar-label"><span>encoded \u00b7 2 Mbps</span><span class="bw-note">\u00d7' + Math.round(red).toLocaleString() + ' smaller</span></div>' +
        '<div class="bw-bar-track"><div class="bw-bar-fill enc" style="width:' + encPct + '%"></div></div></div>';

      var v;
      if (mbps > 1000) {
        v = "\u26a0 At <strong>" + fmtNum(mbps) + " Mbps</strong> the raw stream would not even fit an entire gigabit LAN — and Wi-Fi (a few hundred Mbps at best) is hopeless. Encoding here is not an optimization; it is the difference between \u201cworks\u201d and \u201cphysically impossible\u201d.";
      } else if (mbps > 100) {
        v = "\u26a0 <strong>" + fmtNum(mbps) + " Mbps</strong> would eat a whole wired LAN by itself; Wi-Fi could not carry it reliably. The encoded 2 Mbps, by contrast, fits almost anywhere.";
      } else {
        v = "Even a modest <strong>" + fmtNum(mbps) + " Mbps</strong> is still \u00d7" + Math.round(red).toLocaleString() + " more than the encoded stream needs — and every network in between is shared with other traffic.";
      }
      var fillSec = 128 * 1000 / mbs;
      var fillTxt = fillSec < 90 ? Math.round(fillSec) + " seconds" : Math.round(fillSec / 60) + " minutes";
      verdict.innerHTML = v + " For scale: at this rate, raw frames would fill a 128 GB phone in <strong>" + fillTxt + "</strong>.";
    }

    render();
  }

  /* ============================================================
     3.4 — GLOSSARY GRID
     ============================================================ */

  var glossRoot = LC.$("#glossGrid");
  var glossFilter = LC.$("#glossFilter");
  if (glossRoot) {
    var keys = Object.keys(GLOSSARY).sort(function (a, b) {
      return GLOSSARY[a].title.localeCompare(GLOSSARY[b].title);
    });

    var countEl = LC.$(".gloss-count");

    keys.forEach(function (k) {
      var g = GLOSSARY[k];
      var card = LC.el("div", "gloss-card");
      card.setAttribute("data-gloss", (g.title + " " + g.def).toLowerCase());
      card.innerHTML =
        '<button class="gloss-head"><span class="gloss-title">' + LC.esc(g.title) + "</span>" +
        '<span class="chev">\u25be</span></button>' +
        '<div class="gloss-body"><div class="gloss-inner"><p>' + g.def + "</p></div></div>";
      card.querySelector(".gloss-head").addEventListener("click", function () {
        card.classList.toggle("open");
      });
      glossRoot.appendChild(card);
    });

    if (glossFilter) {
      glossFilter.addEventListener("input", function () {
        var q = glossFilter.value.trim().toLowerCase();
        var shown = 0;
        LC.$$(".gloss-card", glossRoot).forEach(function (card) {
          var hit = !q || card.getAttribute("data-gloss").indexOf(q) !== -1;
          card.style.display = hit ? "" : "none";
          if (hit) shown++;
        });
        if (countEl) countEl.textContent = shown + " / " + keys.length + " terms";
      });
    }
  }

})();
