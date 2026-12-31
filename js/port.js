/* ============================================================
   port.js — Module 1 · Port Serving widgets
   1.1 URL dissection      1.1b machine toggle
   1.3 request flow        1.4 login sequence
   1.5 video pipeline
   ============================================================ */

(function () {
  "use strict";

  /* ============================================================
     1.1 — URL DISSECTION
     ============================================================ */

  var URL_PARTS = [
    {
      key: "scheme",
      label: "http://",
      title: "scheme — plain HTTP",
      text: "The browser speaks plain HTTP to the server. The WebSocket used later for login and " +
            "signaling upgrades on the <em>same port</em> (ws://localhost:8082/ws), and the video " +
            "itself doesn\u2019t use this port at all \u2014 it flows over a separate peer-to-peer " +
            "DTLS/SRTP connection."
    },
    {
      key: "host",
      label: "localhost",
      title: "host — the loopback interface",
      text: "<code>localhost</code> resolves to <code>127.0.0.1</code> \u2014 \u201cthis same " +
            "machine\u201d. The browser is talking to a server running on the PC you are sitting " +
            "at. From another machine you\u2019d use the instrument\u2019s LAN IP instead."
    },
    {
      key: "port",
      label: ":8082",
      title: "port — TCP port 8082",
      text: "<code>appServer.Start(\":8082\")</code> makes Go\u2019s <code>net/http</code> listen " +
            "on <strong>all interfaces</strong> (0.0.0.0:8082), port 8082. Ports below 1024 would " +
            "need root; 8082 is an unprivileged user port \u2014 no sudo needed to serve."
    }
  ];

  var urlRoot = LC.$("#urlDissect");
  if (urlRoot) {
    var bar = LC.el("div", "url-bar");
    var note = LC.el("div", "url-note");

    var spans = [];
    URL_PARTS.forEach(function (p, idx) {
      if (idx === 1) {
        var sep = LC.el("span", "url-seg plain", ":");
        sep.style.border = "none";
        bar.appendChild(sep);
      }
      var s = LC.el("span", "url-seg", LC.esc(p.label));
      s.setAttribute("role", "button");
      s.setAttribute("tabindex", "0");
      s.addEventListener("click", function () { select(idx); });
      s.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(idx); }
      });
      spans.push(s);
      bar.appendChild(s);
    });

    var hint = LC.el("span", "url-seg plain", "  ← click a segment");
    hint.style.fontSize = "12px";
    bar.appendChild(hint);

    function select(idx) {
      spans.forEach(function (s, i) { s.classList.toggle("active", i === idx); });
      var p = URL_PARTS[idx];
      note.innerHTML = "<h5>" + p.title + "</h5><p>" + p.text + "</p>";
    }

    urlRoot.appendChild(bar);
    urlRoot.appendChild(note);
    select(1); /* preselect the host segment */
  }

  /* ============================================================
     1.1b — MACHINE TOGGLE
     ============================================================ */

  var MACHINES = [
    {
      id: "same",
      btn: "On the instrument PC",
      addr: "http://localhost:8082",
      text: "Runs on the same machine as the app \u2014 \u201clocalhost\u201d is the loopback " +
            "interface 127.0.0.1. This is what you do while developing: run the app, open a " +
            "browser tab on the same PC, log in with the credentials from the SQLite database."
    },
    {
      id: "remote",
      btn: "From the doctor\u2019s PC",
      addr: "http://192.168.1.50:8082",
      text: "Same page, different host. Works because <code>\":8082\"</code> binds to all network " +
            "interfaces (0.0.0.0), not just loopback \u2014 the kernel delivers LAN connections to " +
            "the same listener. The doctor\u2019s browser derives the WebSocket URL from " +
            "<code>location.host</code>, so signaling lands on the right machine automatically."
    }
  ];

  var machRoot = LC.$("#machineToggle");
  if (machRoot) {
    var tbar = LC.el("div", "seg-toggle");
    var panel = LC.el("div", "machine-panel");
    var btns = [];

    MACHINES.forEach(function (m, idx) {
      var b = LC.el("button", null, LC.esc(m.btn));
      b.addEventListener("click", function () { pick(idx); });
      tbar.appendChild(b);
      btns.push(b);
    });

    function pick(idx) {
      btns.forEach(function (b, i) { b.classList.toggle("active", i === idx); });
      var m = MACHINES[idx];
      panel.innerHTML =
        '<span class="addr">' + LC.esc(m.addr) + "</span><p>" + m.text + "</p>";
    }

    machRoot.appendChild(tbar);
    machRoot.appendChild(panel);
    pick(0);
  }

  /* ============================================================
     1.3 — REQUEST FLOW SIMULATOR
     ============================================================ */

  var FLOW_NODES = [
    "Browser", "TCP :8082", "ServeMux", "noCache", "FileServer", "embed.FS"
  ];

  var FLOW_STEPS = [
    {
      title: "Browser resolves the address",
      nodes: [0],
      desc: "You type <code>http://localhost:8082</code>. \u201clocalhost\u201d resolves to the " +
            "loopback address 127.0.0.1 \u2014 this same machine \u2014 and the browser opens a " +
            "TCP connection to port 8082.",
      log: ["GET / HTTP/1.1", "Host: localhost:8082", ""],
      logCls: "l-req",
      src: "(your browser)"
    },
    {
      title: "The Go listener accepts",
      nodes: [1],
      desc: "The kernel hands the connection to the Go process listening on 0.0.0.0:8082 \u2014 " +
            "started by <code>app.Run()</code> in a background goroutine so the Fyne window never " +
            "blocks on it. (The log text says \u201c:8080\u201d \u2014 a stale string; the real " +
            "port is the argument to <code>Start()</code>.)",
      code: "go func() {\n    log.Println(\"WebRTC server starting on :8080\")\n    if err := appServer.Start(\":8082\"); err != nil {\n        log.Printf(\"WebRTC server error: %v\", err)\n    }\n}()",
      log: ["\u2192 connection accepted by net/http listener (0.0.0.0:8082)"],
      logCls: "l-note",
      src: "internal/app/app.go"
    },
    {
      title: "ServeMux matches the route \u201c/\u201d",
      nodes: [2],
      desc: "Every request is matched against the registered routes. <code>\"/\"</code> is the " +
            "catch-all, so the browser\u2019s plain page request goes to " +
            "<code>noCache(FileServer(\u2026))</code>. A request to <code>/ws</code> would instead " +
            "hit <code>WebSocketHandler</code> \u2014 the signaling endpoint.",
      code: "mux := http.NewServeMux()\n\nmux.Handle(\"/\", noCache(http.FileServer(http.FS(web.Files))))\nmux.HandleFunc(\"/ws\", s.WebSocketHandler)",
      log: ["\u2192 route \"/\" matched \u2192 noCache(FileServer(http.FS(web.Files)))"],
      logCls: "l-note",
      src: "internal/server/httpserver.go \u2014 RegisterRoutes()"
    },
    {
      title: "noCache sets its headers",
      nodes: [3],
      desc: "A tiny middleware wraps the FileServer and stamps " +
            "<code>Cache-Control: no-cache, no-store, must-revalidate</code> on every response \u2014 " +
            "so a rebuilt server never pairs with yesterday\u2019s cached JavaScript.",
      code: "func noCache(next http.Handler) http.Handler {\n    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {\n        w.Header().Set(\"Cache-Control\", \"no-cache, no-store, must-revalidate\")\n        w.Header().Set(\"Pragma\", \"no-cache\")\n        next.ServeHTTP(w, r)\n    })\n}",
      log: ["\u2192 headers set: Cache-Control: no-cache, no-store, must-revalidate"],
      logCls: "l-note",
      src: "internal/server/httpserver.go"
    },
    {
      title: "FileServer reads from the embedded filesystem",
      nodes: [4, 5],
      desc: "<code>http.FS(web.Files)</code> adapts the <code>embed.FS</code> for the standard " +
            "FileServer. Requesting \u201c/\u201d serves <code>index.html</code> automatically. The " +
            "bytes come straight out of the executable \u2014 <strong>no <code>./web</code> folder " +
            "on disk is needed</strong>.",
      code: "// web/embed.go\n//\n//go:embed index.html js css images\nvar Files embed.FS\n\n// httpserver.go\nmux.Handle(\"/\", noCache(http.FileServer(http.FS(web.Files))))",
      log: ["\u2192 lookup \"index.html\" in embedded FS \u2014 14.2 KB found"],
      logCls: "l-note",
      src: "web/embed.go + internal/server/httpserver.go"
    },
    {
      title: "The response goes back",
      nodes: [4, 3, 2, 1, 0],
      desc: "200 OK, <code>text/html</code>. The browser starts parsing the page. This is the " +
            "login page \u2014 <code>index.html</code> with the <code>#loginOverlay</code> card.",
      log: ["\u2190 200 OK  text/html  (index.html)"],
      logCls: "l-ok",
      src: "(response)"
    },
    {
      title: "Assets \u2014 more GETs, same route",
      nodes: [0, 2, 5],
      desc: "While parsing, the browser requests <code>css/style.css</code>, " +
            "<code>js/webrtc.js</code>, <code>js/controls.js</code>, <code>js/app.js</code> and " +
            "the logo images \u2014 every one is another plain GET through the same " +
            "<code>/</code> route, served from the same embedded filesystem.",
      log: ["GET /css/style.css   \u2190 200 OK", "GET /js/app.js       \u2190 200 OK", "GET /js/webrtc.js   \u2190 200 OK", "GET /js/controls.js \u2190 200 OK", "GET /images/main_logo.png \u2190 200 OK"],
      logCls: "l-req",
      src: "(browser \u2192 embed.FS)"
    },
    {
      title: "Login overlay is visible \u2014 page loaded",
      nodes: [0],
      desc: "What you see now is only the login card. Everything else \u2014 " +
            "<code>#topNav</code>, <code>#microscopeApp</code> (the video + control panel) \u2014 " +
            "stays <code>hidden</code> until credentials are accepted. From here on, everything " +
            "happens over the WebSocket, not plain HTTP.",
      log: ["page ready \u2014 waiting for user to enter email + access code"],
      logCls: "l-note",
      src: "web/index.html + web/js/app.js"
    }
  ];

  var flowRoot = LC.$("#requestFlow");
  if (flowRoot) {
    var state = { step: 0, auto: null };

    var nodesBar = LC.el("div", "flow-nodes");
    var nodeEls = [];
    FLOW_NODES.forEach(function (name, i) {
      var n = LC.el("div", "fnode", '<span class="fn-idx">node ' + (i + 1) + "</span>" + LC.esc(name));
      nodesBar.appendChild(n);
      nodeEls.push(n);
    });

    var panel = LC.el("div", "flow-step-panel");
    var descBox = LC.el("div", "step-desc");
    var codeBox = LC.el("div", null);
    panel.appendChild(descBox);
    panel.appendChild(codeBox);

    var term = LC.el("div", "terminal");
    term.innerHTML =
      '<div class="terminal-bar"><span class="dot r"></span><span class="dot y"></span>' +
      '<span class="dot g"></span><span class="terminal-title">request log \u2014 localhost:8082</span></div>';
    var tlog = LC.el("div", "tlog");
    term.appendChild(tlog);

    var controls = LC.el("div", "flow-controls");
    var btnPrev = LC.el("button", "btn", "\u2190 Prev");
    var btnNext = LC.el("button", "btn primary", "Next \u2192");
    var btnAuto = LC.el("button", "btn", "\u25b6 Auto-play");
    var btnReset = LC.el("button", "btn", "\u21bb Reset");
    var count = LC.el("span", "step-count", "");
    controls.appendChild(btnPrev);
    controls.appendChild(btnNext);
    controls.appendChild(btnAuto);
    controls.appendChild(btnReset);
    controls.appendChild(count);

    flowRoot.appendChild(nodesBar);
    flowRoot.appendChild(controls);
    flowRoot.appendChild(panel);
    flowRoot.appendChild(term);

    function render() {
      var s = FLOW_STEPS[state.step];

      nodeEls.forEach(function (n, i) {
        var active = s.nodes.indexOf(i) !== -1;
        var done = s.nodes.indexOf(i) === -1 && s.nodes.indexOf(0) === 0 && state.step === FLOW_STEPS.length - 1;
        n.classList.toggle("active", active);
        n.classList.toggle("done", !active && state.step > 0 && FLOW_STEPS.slice(0, state.step + 1).some(function (st) {
          return st.nodes.indexOf(i) !== -1;
        }));
      });

      descBox.innerHTML =
        "<h4>Step " + (state.step + 1) + " \u00b7 " + s.title + "</h4><p>" + s.desc + "</p>" +
        '<span class="src">' + s.src + "</span>";

      if (s.code) {
        codeBox.innerHTML =
          '<div class="terminal" style="margin:0"><div class="terminal-bar">' +
          '<span class="terminal-title">' + LC.esc(s.src) + "</span></div><pre><code>" +
          LC.esc(s.code) + "</code></pre></div>";
        LC.highlight(codeBox.querySelector("code"));
      } else {
        codeBox.innerHTML = "";
      }

      count.textContent = (state.step + 1) + " / " + FLOW_STEPS.length;
      btnPrev.disabled = state.step === 0;
      btnNext.disabled = state.step === FLOW_STEPS.length - 1;
    }

    function logStep() {
      var s = FLOW_STEPS[state.step];
      (s.log || []).forEach(function (line) {
        var d = LC.el("div", s.logCls || "", LC.esc(line));
        tlog.appendChild(d);
      });
      tlog.scrollTop = tlog.scrollHeight;
    }

    function goto(i) {
      var clamped = Math.max(0, Math.min(FLOW_STEPS.length - 1, i));
      if (clamped === state.step) return;
      state.step = clamped;
      render();
      logStep();
    }

    btnPrev.addEventListener("click", function () { goto(state.step - 1); });
    btnNext.addEventListener("click", function () { goto(state.step + 1); });
    btnReset.addEventListener("click", function () {
      stopAuto();
      state.step = 0;
      tlog.innerHTML = "";
      render();
      logStep();
    });
    btnAuto.addEventListener("click", function () {
      if (state.auto) { stopAuto(); return; }
      btnAuto.textContent = "\u2758 Stop";
      state.auto = setInterval(function () {
        if (state.step >= FLOW_STEPS.length - 1) { goto(0); tlog.innerHTML = ""; logStep(); }
        else goto(state.step + 1);
      }, 1600);
    });
    function stopAuto() {
      if (state.auto) { clearInterval(state.auto); state.auto = null; }
      btnAuto.textContent = "\u25b6 Auto-play";
    }

    render();
    logStep();
  }

  /* ============================================================
     1.4 — LOGIN SEQUENCE (chat simulator)
     ============================================================ */

  /* dir: "b" browser\u2192server, "s" server\u2192browser, "e" event */
  var SEQ_STEPS = [
    {
      dir: "e",
      who: "browser",
      msg: "new WebSocket(\u201cws://localhost:8082/ws\u201d)",
      note: "The page upgrades the same HTTP server port to a WebSocket. The URL is derived from location.host, so it always points at whoever served the page.",
      code: "connectWebRTC(email, code)\n\n// web/js/webrtc.js\nws = new WebSocket(getWebSocketURL());\n// \u2192 ws://localhost:8082/ws\n\n// internal/server/websocket.go \u2014 same port\nconn, err := upgrader.Upgrade(w, r, nil)"
    },
    {
      dir: "b",
      who: "browser \u2192 server",
      msg: '{ "type": "auth", "email": "doctor@hospital.com", "code": "123456" }',
      note: "Must be the FIRST message on the socket. Anything else is refused before any signaling happens.",
      code: "// internal/server/websocket.go\nvar auth SignalMessage\nif err := conn.ReadJSON(&auth); err != nil { return }\n\nif auth.Type != \"auth\" || validateAuth(auth.Email, auth.Code) != nil {\n    _ = send(SignalMessage{Type: \"unauthorized\", Message: \"invalid username or access code\"})\n    return\n}"
    },
    {
      dir: "e",
      who: "server",
      msg: "validateAuth(email, code) \u2014 SQLite lookup",
      note: "The pair is compared against the remote_user row in internal/data/microscope.db (re-read on every attempt \u2014 no restart needed to change it).",
      code: "// internal/server/auth.go\nuser, err := dbstore.GetRemoteUser()\n// SELECT email, access_code FROM remote_user\nif err != nil || user.Email != email || user.AccessCode != code {\n    return fmt.Errorf(\"invalid username or access code\")\n}"
    },
    {
      dir: "s",
      who: "server \u2192 browser",
      msg: '{ "type": "auth-ok" }',
      note: "Only now does the browser leave the login screen and start negotiating video. On failure the socket is closed with \u201cunauthorized\u201d instead.",
      code: "if err := send(SignalMessage{Type: \"auth-ok\"}); err != nil {\n    return\n}"
    },
    {
      dir: "e",
      who: "server",
      msg: "Sessions.Start(email, sc) \u2014 one doctor at a time",
      note: "The session manager holds a single slot. A second login replaces the first: the older browser is notified (\u201csession-ended\u201d) and dropped.",
      code: "sc := &sessionConn{send: send, ws: conn}\ns.Sessions.Start(auth.Email, sc)\ndefer s.Sessions.Stop(sc)"
    },
    {
      dir: "s",
      who: "server \u2192 browser",
      msg: '{ "type": "control-granted" }',
      note: "The doctor holds control at login. If the technician currently holds it, \u201ccontrol-state\u201d is sent instead and the page stays video-only.",
      code: "if err := s.Sessions.HandControl(sc); err != nil {\n    _ = send(SignalMessage{Type: \"control-state\", Owner: \"technician\", \u2026})\n} else {\n    _ = send(SignalMessage{Type: \"control-granted\"})\n}"
    },
    {
      dir: "s",
      who: "server \u2192 browser",
      msg: '{ "type": "camera-state", "message": "basler" }',
      note: "Tells the browser which camera the stream starts on \u2014 the Switcher can swap Basler \u2194 webcam later without renegotiating.",
      code: "if s.Switcher != nil {\n    _ = send(SignalMessage{Type: \"camera-state\", Message: s.Switcher.ActiveName()})\n}"
    },
    {
      dir: "e",
      who: "browser",
      msg: "RTCPeerConnection + addTransceiver(\u201cvideo\u201d, recvonly)",
      note: "The doctor\u2019s PC has no camera. Without this recvonly transceiver the SDP offer would contain no video section \u2014 and the server\u2019s H.264 track would never be negotiated.",
      code: "// web/js/webrtc.js\npeerConnection = new RTCPeerConnection({\n    iceServers: [ STUN, TURN \u2026 ]\n});\npeerConnection.addTransceiver(\"video\", { direction: \"recvonly\" });"
    },
    {
      dir: "b",
      who: "browser \u2192 server",
      msg: '{ "type": "offer", "sdp": "\u2014v=0 \u25b8 recvonly video \u2026\u2014" }',
      note: "createOffer() + setLocalDescription() on the browser, then the offer travels over the WebSocket.",
      code: "const offer = await peerConnection.createOffer();\nawait peerConnection.setLocalDescription(offer);\nsendSocketMessage({ type: \"offer\", sdp: offer.sdp });"
    },
    {
      dir: "e",
      who: "server",
      msg: "SetRemoteDescription \u2192 CreateAnswer \u2192 SetLocalDescription",
      note: "Classic SDP answer dance on the Go side (pion). The answer is sent back on the same socket.",
      code: "if err := peer.PC.SetRemoteDescription(offer); err != nil { \u2026 }\nanswer, err := peer.PC.CreateAnswer(nil)\nif err := peer.PC.SetLocalDescription(answer); err != nil { \u2026 }"
    },
    {
      dir: "s",
      who: "server \u2192 browser",
      msg: '{ "type": "answer", "sdp": "\u2014answer\u2014" }',
      note: "The browser applies it with setRemoteDescription \u2014 and flushes any ICE candidates that arrived before the answer (pendingCandidates)."
    },
    {
      dir: "e",
      who: "server",
      msg: "videoStarted.Do(\u2026) \u2014 the Broadcaster starts",
      note: "Happens on the FIRST offer only (sync.Once). A goroutine now runs camera \u2192 H.264 \u2192 track until the context is cancelled on disconnect.",
      code: "videoStarted.Do(func() {\n    ctx, cancel := context.WithCancel(context.Background())\n    streamCancel = cancel\n    go func() {\n        if err := s.Broadcaster.Start(ctx, peer.Track); err != nil && ctx.Err() == nil {\n            log.Println(\"Video streaming:\", err)\n        }\n    }()\n})"
    },
    {
      dir: "b",
      who: "browser \u2194 server",
      msg: '{ "type": "candidate", \u2026 } \u00d7 n (trickle ICE, both ways)',
      note: "Each side sends ICE candidates as they are discovered, over the same WebSocket. On localhost the peers pair host\u2194host \u2014 a direct loopback connection.",
      code: "// browser\npeerConnection.onicecandidate = (e) => {\n    if (e.candidate) sendSocketMessage({ type: \"candidate\", candidate: e.candidate });\n};\n\n// server (pion buffers until remote description exists)\npeer.PC.OnICECandidate(func(c *webrtc.ICECandidate) { \u2026 send(\u2026) })"
    },
    {
      dir: "e",
      who: "peer connection",
      msg: "DTLS handshake \u2192 SRTP keys \u2192 PeerConnectionStateConnected",
      note: "Once a candidate pair is picked, pion completes the DTLS handshake. All media from here flows encrypted as SRTP \u2014 not through the WebSocket, and not through port 8082.",
      code: "peer.PC.OnConnectionStateChange(func(state webrtc.PeerConnectionState) {\n    if state == webrtc.PeerConnectionStateConnected {\n        _ = send(SignalMessage{Type: \"connected\"})\n    }\n})"
    },
    {
      dir: "s",
      who: "server \u2192 browser",
      msg: '{ "type": "connected" }',
      note: "The page flips its status to \u201cMicroscope Connected\u201d, shows the LIVE badge and requests the slide map.",
      code: "// web/js/webrtc.js \u2014 case \"connected\":\ndocument.getElementById(\"livePill\").classList.remove(\"hidden\");\nsendSocketMessage({ type: \"getImage\" });"
    },
    {
      dir: "e",
      who: "\u25b8 \u25b8 \u25b8",
      msg: "\u25c0 H.264 video frames over SRTP \u2014 controls over the WS \u25b6\u25b6",
      note: "Video plays in the &lt;video&gt; element (ontrack \u2192 srcObject). Commands like move-x / home / capture-overview go over this same WebSocket as \u201ccontrol\u201d messages; results return as control-response.",
      code: "// web/js/webrtc.js\npeerConnection.ontrack = (event) => {\n    video.srcObject = event.streams[0];\n    video.play();\n};\n\nsendMicroscopeCommand(\"move-x\", 10); // \u2192 {type:\"control\", command:\"move-x\", value:10}"
    }
  ];

  var seqRoot = LC.$("#loginSeq");
  if (seqRoot) {
    var sState = { step: -1, bubbles: [] };

    var wrap = LC.el("div", "seq-wrap");
    var chatCol = LC.el("div", null);
    var chat = LC.el("div", "seq-chat");
    chat.style.display = "flex";
    chat.style.flexDirection = "column";
    chatCol.appendChild(chat);

    var sideCol = LC.el("div", "seq-side");
    var legend = LC.el("div", "seq-legend",
      '<span class="lg"><span class="sw" style="background:var(--teal)"></span> browser</span>' +
      '<span class="lg"><span class="sw" style="background:var(--blue)"></span> server (:8082)</span>' +
      '<span class="lg"><span class="sw" style="background:var(--line);border:1px solid var(--muted)"></span> internal event</span>');
    var codeBox2 = LC.el("div", "seq-code");
    codeBox2.innerHTML =
      '<div class="seq-code-head"><span id="seqCodeTitle">code for the selected step</span></div>' +
      '<pre><code id="seqCodeBody">// press \u201cNext message\u201d to replay a doctor session \u2026\n</code></pre>';
    sideCol.appendChild(legend);
    sideCol.appendChild(codeBox2);

    wrap.appendChild(chatCol);
    wrap.appendChild(sideCol);

    var sControls = LC.el("div", "flow-controls");
    var sNext = LC.el("button", "btn primary", "Next message \u2192");
    var sAll = LC.el("button", "btn", "Replay all");
    var sReset = LC.el("button", "btn", "\u21bb Reset");
    var sCount = LC.el("span", "step-count", "");
    sControls.appendChild(sNext);
    sControls.appendChild(sAll);
    sControls.appendChild(sReset);
    sControls.appendChild(sCount);

    var head = LC.el("div", null, "<p style=\u0022margin:0 0 14px;color:var(--muted);font-size:13.5px\u0022>" +
      "Everything below happens on <strong>one WebSocket</strong> \u2014 <code>ws://\u2026/ws</code> " +
      "\u2014 the same port 8082. Click any message to re-show its code.</p>");

    seqRoot.appendChild(head);
    seqRoot.appendChild(wrap);
    seqRoot.appendChild(sControls);

    var codeTitle = codeBox2.querySelector("#seqCodeTitle");
    var codeBody = codeBox2.querySelector("#seqCodeBody");

    function showCode(i) {
      var st = SEQ_STEPS[i];
      codeTitle.textContent = "step " + (i + 1) + " \u00b7 " + st.who;
      codeBody.textContent = st.code || "// (no snippet \u2014 see note)";
      LC.highlight(codeBody);
    }

    function selectBubble(i) {
      sState.bubbles.forEach(function (b, j) {
        b.classList.toggle("selected", j === i);
      });
      showCode(i);
    }

    function addBubble(i) {
      var st = SEQ_STEPS[i];
      var b = LC.el("div", "bubble new " + (st.dir === "b" ? "b-b" : st.dir === "s" ? "b-s" : "b-ev"),
        '<span class="who">' + LC.esc(st.who) + "</span>" + LC.esc(st.msg));
      b.addEventListener("click", function () { selectBubble(i); });
      chat.appendChild(b);
      sState.bubbles.push(b);
      chat.scrollTop = chat.scrollHeight;
      selectBubble(i);

      if (st.note) {
        var tip = LC.el("div", null, "<p style=\u0022margin:2px 0 12px;font-size:12.5px;color:var(--muted)\u0022>" + st.note + "</p>");
        chat.appendChild(tip);
        chat.scrollTop = chat.scrollHeight;
      }
    }

    function next() {
      if (sState.step >= SEQ_STEPS.length - 1) return;
      sState.step++;
      addBubble(sState.step);
      sCount.textContent = (sState.step + 1) + " / " + SEQ_STEPS.length;
      sNext.disabled = sState.step >= SEQ_STEPS.length - 1;
    }

    sNext.addEventListener("click", next);
    sAll.addEventListener("click", function () {
      resetSeq();
      var i = 0;
      var iv = setInterval(function () {
        next();
        i++;
        if (i >= SEQ_STEPS.length) clearInterval(iv);
      }, 550);
    });
    function resetSeq() {
      sState.step = -1;
      sState.bubbles = [];
      chat.innerHTML = "";
      codeBody.textContent = "// press \u201cNext message\u201d to replay a doctor session \u2026";
      LC.highlight(codeBody);
      codeTitle.textContent = "code for the selected step";
      sCount.textContent = "0 / " + SEQ_STEPS.length;
      sNext.disabled = false;
    }
    sReset.addEventListener("click", resetSeq);

    sCount.textContent = "0 / " + SEQ_STEPS.length;
  }

  /* ============================================================
     1.5 — VIDEO PIPELINE
     ============================================================ */

  var STAGES = [
    {
      name: "Basler camera",
      sub: "Pylon SDK \u00b7 cgo",
      desc: "Continuous acquisition at 30 fps. The stream grabber registers 5 reusable memory buffers and re-queues each one after the frame is copied out. Pixel format BGR8 (falls back to Mono8). With no device attached, Pylon\u2019s camera emulator keeps the stream alive \u2014 handy for development.",
      src: "internal/camera/basler/capture.go"
    },
    {
      name: "RetrieveFrame",
      sub: "RGBA or Gray",
      desc: "Waits up to 1 s for a frame, converts BGR8\u2192RGBA (or Mono8\u2192Gray) into Go image memory and returns the buffer to the camera. The GUI preview pulls from this same grab loop \u2014 StartGrabbing is idempotent, so desktop view and web stream share one acquisition.",
      src: "internal/camera/basler/capture.go"
    },
    {
      name: "CameraSource loop",
      sub: "frame pacing",
      desc: "Drops frames that arrive faster than 90% of the target interval, keeping the H.264 timeline real-time. Also watches the Switcher: when the camera changes, the loop restarts so the encoder is rebuilt for the new frame size \u2014 the new encoder starts with a keyframe, so no WebRTC renegotiation is needed.",
      src: "internal/streaming/camerasource.go"
    },
    {
      name: "swscale",
      sub: "\u2192 YUV420P",
      desc: "FFmpeg\u2019s software scaler (linked directly via cgo) converts the camera\u2019s RGBA or GRAY8 pixels \u2014 including padded rows (pylon PaddingX) \u2014 into the planar YUV420P that x264 wants. Padded rows are consumed in place via linesize; no extra copies.",
      src: "internal/streaming/h264encoder.go"
    },
    {
      name: "libx264 encode",
      sub: "ultrafast \u00b7 zerolatency",
      desc: "The in-process encoder (same as \u201cffmpeg -c:v libx264\u201d): preset ultrafast, tune zerolatency, a keyframe every second (GOP = fps). Each output is a complete H.264 access unit handed to the emit callback.",
      src: "internal/streaming/h264encoder.go"
    },
    {
      name: "Broadcaster",
      sub: "WriteSample",
      desc: "Receives each encoded access unit and writes it into the WebRTC track with a duration of exactly 1/30 s. Started once per session (sync.Once) when the first SDP offer arrives; its context is cancelled when the browser disconnects.",
      src: "internal/streaming/webrtcsink.go"
    },
    {
      name: "RTP packetize",
      sub: "pion/webrtc",
      desc: "The track (H.264, packetization-mode=1, profile 42e01f, 90 kHz clock) chops samples into RTP packets and hands them to the SRTP transport of the peer connection.",
      src: "internal/streaming/config.go + peerconnection.go"
    },
    {
      name: "browser <video>",
      sub: "SRTP \u2192 screen",
      desc: "Frames arrive encrypted over the peer connection (not over the WebSocket, not over port 8082). ontrack sets video.srcObject; the \u201cplaying\u201d event drops the loading overlay. On localhost the peer pair is host\u2194host \u2014 a direct loopback connection.",
      src: "web/js/webrtc.js"
    }
  ];

  var pipeRoot = LC.$("#pipeline");
  if (pipeRoot) {
    var pState = { active: 0, timer: null, selected: 0 };

    var grid = LC.el("div", "pipe");
    var stageEls = [];
    STAGES.forEach(function (st, i) {
      var s = LC.el("div", "stage",
        '<span class="st-idx">stage ' + (i + 1) + "</span>" +
        '<span class="st-name">' + LC.esc(st.name) + "</span>" +
        '<span class="st-sub">' + LC.esc(st.sub) + "</span>");
      s.addEventListener("click", function () {
        pState.selected = i;
        renderDetail();
        stageEls.forEach(function (x, j) { x.classList.toggle("selected", j === i); });
      });
      grid.appendChild(s);
      stageEls.push(s);
    });

    var detail = LC.el("div", "stage-detail");
    var pControls = LC.el("div", "flow-controls");
    var pPlay = LC.el("button", "btn primary", "\u25b6 Play");
    pControls.appendChild(pPlay);

    pipeRoot.appendChild(pControls);
    pipeRoot.appendChild(grid);
    pipeRoot.appendChild(detail);

    function renderDetail() {
      var st = STAGES[pState.selected];
      detail.innerHTML =
        "<h4>" + (pState.selected + 1) + " \u00b7 " + LC.esc(st.name) + " \u2014 " + LC.esc(st.sub) + "</h4>" +
        "<p>" + st.desc + "</p>" +
        '<span class="src">' + LC.esc(st.src) + "</span>";
    }

    function tick() {
      pState.active = (pState.active + 1) % STAGES.length;
      stageEls.forEach(function (s, i) {
        s.classList.toggle("active", i === pState.active);
      });
    }

    pPlay.addEventListener("click", function () {
      if (pState.timer) {
        clearInterval(pState.timer);
        pState.timer = null;
        pPlay.textContent = "\u25b6 Play";
        stageEls.forEach(function (s) { s.classList.remove("active"); });
        return;
      }
      pPlay.textContent = "\u2758 Pause";
      stageEls[pState.active].classList.add("active");
      pState.timer = setInterval(tick, 900);
    });

    renderDetail();
    stageEls[0].classList.add("selected");
  }

})();
