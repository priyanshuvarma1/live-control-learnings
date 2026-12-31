/* ============================================================
   linux.js — Module 2 · Linux Setup widgets
   2.1 miniopencv comparison   2.2 cmake flag explorer
   2.4 docker layers           2.5 deb walkthrough
   2.6 udev permissions
   ============================================================ */

(function () {
  "use strict";

  /* ============================================================
     2.1 — WHY MINIOPENCV (comparison toggle)
     ============================================================ */

  var CMP = {
    old: {
      label: "gocv / apt libopencv-dev",
      stats: [
        { v: "11", k: "OpenCV .so modules" },
        { v: "~30+ min", k: "source build time" },
        { v: "full API", k: "exposed to Go" },
        { v: "GTK + dnn", k: "dependency chains" }
      ],
      note: "<strong>The old way:</strong> gocv exposes the whole OpenCV API, so its setup built the " +
            "full library (main repo + opencv_contrib) and the apt <code>libopencv-dev</code> " +
            "package installed every module. The linker pulled in whatever the gocv-era code " +
            "touched \u2014 11 dynamically linked modules, highgui/GTK and dnn included."
    },
    now: {
      label: "miniopencv (now)",
      stats: [
        { v: "4", k: "OpenCV .so modules" },
        { v: "minutes", k: "source build time" },
        { v: "~25 fns", k: "callable from Go" },
        { v: "none", k: "GUI dependency chains" }
      ],
      note: "<strong>The new way:</strong> <code>internal/miniopencv/</code> is a small hand-written " +
            "C wrapper (<code>miniopencv.cpp</code> / <code>miniopencv.h</code>) over just " +
            "core, imgproc, imgcodecs and videoio. ~3\u00d7 fewer bundled libraries, minutes " +
            "instead of half an hour to build \u2014 the trade-off is that only the ~25 wrapped " +
            "functions are callable from Go; any new OpenCV feature needs the wrapper extended first."
    }
  };

  var CMP_ROWS = [
    { m: "core",      old: true,  now: true,  why: "Mat, meanStdDev, LUT, flip" },
    { m: "imgproc",   old: true,  now: true,  why: "cvtColor, resize, thresholds, Laplacian" },
    { m: "imgcodecs", old: true,  now: true,  why: "imwrite" },
    { m: "videoio",   old: true,  now: true,  why: "VideoCapture (webcam + overview)" },
    { m: "highgui",   old: true,  now: false, why: "no \u2014 the GUI is Fyne" },
    { m: "video",     old: true,  now: false, why: "no background subtraction / optical flow" },
    { m: "objdetect", old: true,  now: false, why: "no cascade / HOG detection" },
    { m: "calib3d",   old: true,  now: false, why: "not used" },
    { m: "features2d",old: true,  now: false, why: "not used" },
    { m: "dnn",       old: true,  now: false, why: "no neural-net inference" },
    { m: "photo",     old: true,  now: false, why: "not used" }
  ];

  var cmpRoot = LC.$("#compareWidget");
  if (cmpRoot) {
    var mode = "now";

    var tbar = LC.el("div", "seg-toggle");
    var bOld = LC.el("button", null, "gocv / apt (old)");
    var bNew = LC.el("button", null, "miniopencv (now)");
    tbar.appendChild(bOld);
    tbar.appendChild(bNew);

    var statsBox = LC.el("div", "cmp-stats");
    var tableWrap = LC.el("div", "table-wrap");
    var note = LC.el("div", "cmp-note");

    cmpRoot.appendChild(tbar);
    cmpRoot.appendChild(LC.el("div", null, null)).style.height = "14px";
    cmpRoot.appendChild(statsBox);
    cmpRoot.appendChild(tableWrap);
    cmpRoot.appendChild(note);

    function render() {
      bOld.classList.toggle("active", mode === "old");
      bNew.classList.toggle("active", mode === "now");

      statsBox.innerHTML = CMP[mode].stats.map(function (s) {
        return '<div class="stat hot"><span class="v">' + LC.esc(s.v) + '</span><span class="k">' + LC.esc(s.k) + "</span></div>";
      }).join("");

      var other = mode === "old" ? "now" : "old";
      var rows = CMP_ROWS.map(function (r) {
        var mine = mode === "old" ? r.old : r.now;
        var otherHas = other === "old" ? r.old : r.now;
        var cell = mine ? '<td class="yes ' + (mine ? "hl" : "") + '">\u2713</td>'
                         : '<td class="no">\u2014</td>';
        var otherCell = otherHas ? '<td class="yes dim">\u2713</td>' : '<td class="no dim">\u2014</td>';
        return "<tr><td><code>" + LC.esc(r.m) + "</code></td>" +
          (mode === "old" ? cell + otherCell : otherCell + cell) +
          '<td class="dim">' + LC.esc(r.why) + "</td></tr>";
      }).join("");

      tableWrap.innerHTML =
        "<table class=\u0022cmp-table\u0022><thead><tr><th>module</th>" +
        "<th>" + LC.esc(CMP[mode].label) + "</th>" +
        "<th>" + LC.esc(CMP[other].label) + "</th>" +
        "<th>used by LiveControl?</th></tr></thead><tbody>" + rows + "</tbody></table>";

      note.innerHTML = CMP[mode].note;
    }

    bOld.addEventListener("click", function () { mode = "old"; render(); });
    bNew.addEventListener("click", function () { mode = "now"; render(); });
    render();
  }

  /* ============================================================
     2.2 — CMAKE FLAG EXPLORER
     ============================================================ */

  var FLAGS = [
    { f: "CMAKE_BUILD_TYPE=Release", b: "on", why: "Optimized, no debug info \u2014 smaller libraries." },
    { f: "CMAKE_INSTALL_PREFIX=\u2026/install", b: "on", why: "Final path inside the CI container must be /opt/miniopencv/install; any local prefix works as long as the tarball layout matches." },
    { f: "BUILD_SHARED_LIBS=ON", b: "req", why: "Required \u2014 the deb bundles .so files next to the binary and finds them via the $ORIGIN/../lib RUNPATH." },
    { f: "BUILD_LIST=core,imgproc,imgcodecs,videoio", b: "req", why: "The heart of it: builds only the 4 modules the wrapper uses and skips highgui, dnn, calib3d and everything else." },
    { f: "BUILD_JPEG=ON", b: "on", why: "Bundles libjpeg for imgcodecs \u2014 JPEG is what ws.jpg / ws_slot1.jpg are saved as." },
    { f: "BUILD_TESTS=OFF / PERF / EXAMPLES", b: "off", why: "Faster build, and nothing gets installed that isn\u2019t needed." },
    { f: "WITH_TIFF=OFF", b: "off", why: "No TIFF codec \u2014 LiveControl never reads or writes TIFF." },
    { f: "WITH_WEBP=OFF", b: "off", why: "No WebP codec \u2014 same reasoning." },
    { f: "WITH_OPENEXR=OFF", b: "off", why: "No EXR support compiled in." },
    { f: "WITH_OPENJPEG=OFF", b: "off", why: "Skips building JPEG 2000 from source; the runtime deb still Depends on the distro\u2019s libopenjp2-7 for imgcodecs." },
    { f: "WITH_FFMPEG=OFF", b: "off", why: "H.264 encoding is done directly through libavcodec (internal/streaming/h264encoder.go), not through OpenCV \u2014 so the whole FFmpeg-in-OpenCV backend is dead weight." },
    { f: "WITH_GSTREAMER=OFF", b: "off", why: "Same \u2014 capture goes through V4L2 and the Basler SDK, not GStreamer." },
    { f: "WITH_V4L=ON", b: "on", why: "Enables the V4L2 capture backend \u2014 needed by the webcam and the overview-capture VideoCapture paths." },
    { f: "WITH_LIBV4L=OFF", b: "off", why: "Use the raw kernel V4L2 API instead of the libv4l wrapper \u2014 one less runtime library to bundle." },
    { f: "WITH_GTK=OFF", b: "off", why: "No highgui in the build at all \u2014 the GUI is Fyne. Also keeps the whole GTK stack out of the dependency tree." }
  ];

  var flagRoot = LC.$("#flagGrid");
  if (flagRoot) {
    var fGrid = LC.el("div", "flag-grid");
    FLAGS.forEach(function (fl) {
      var cls = fl.b === "on" ? "on" : fl.b === "off" ? "off" : "req";
      var txt = fl.b === "on" ? "ON" : fl.b === "off" ? "OFF" : "MUST";
      var card = LC.el("div", "flag-card");
      card.innerHTML =
        '<div class="flag-head"><span class="flag-badge ' + cls + '">' + txt + "</span>" +
        '<span class="flag-name">' + LC.esc(fl.f) + "</span></div>" +
        '<div class="flag-body"><div class="flag-inner"><p class="flag-why">' + fl.why + "</p></div></div>";
      card.addEventListener("click", function () { card.classList.toggle("open"); });
      fGrid.appendChild(card);
    });
    flagRoot.appendChild(fGrid);
  }

  /* ============================================================
     2.4 — DOCKER LAYERS
     ============================================================ */

  var LAYERS = [
    {
      title: "ubuntu:24.04",
      sub: "FROM ubuntu:24.04",
      code: "FROM ubuntu:24.04\n\nENV DEBIAN_FRONTEND=noninteractive\nENV CGO_ENABLED=1\nENV PATH=\"/usr/local/go/bin:${PATH}\"",
      note: "A clean, fixed base. CGO is mandatory here \u2014 Pylon, OpenCV and FFmpeg are all linked through cgo."
    },
    {
      title: "Build dependencies",
      sub: "apt: compilers, headers, FFmpeg dev libs",
      code: "RUN apt-get update && apt-get install -y \\\n    build-essential \\\n    pkg-config \\\n    curl \\\n    ca-certificates \\\n    libgl1-mesa-dev \\\n    xorg-dev \\\n    libgtk-3-dev \\\n    libavcodec-dev \\\n    libavutil-dev \\\n    libswscale-dev \\\n    && rm -rf /var/lib/apt/lists/*",
      note: "GCC + X11/OpenGL headers compile Fyne\u2019s GLFW/OpenGL stack; the FFmpeg dev libs are what internal/streaming/h264encoder.go links against (-lavcodec -lswscale -lavutil)."
    },
    {
      title: "Go toolchain",
      sub: "go1.26.4 \u2192 /usr/local/go",
      code: "RUN curl -fsSL \\\n    https://go.dev/dl/go1.26.4.linux-amd64.tar.gz \\\n    -o /tmp/go.tar.gz \\\n    && tar -C /usr/local -xzf /tmp/go.tar.gz \\\n    && rm /tmp/go.tar.gz",
      note: "Pinned Go version so builds are reproducible; PATH was set in the base layer."
    },
    {
      title: "Basler Pylon",
      sub: "COPY pylon-debs \u2192 dpkg -i \u2192 trim",
      code: "COPY pylon-debs/ /tmp/pylon/\n\nRUN dpkg -i /tmp/pylon/*.deb \\\n    || (apt-get update && apt-get install -f -y && dpkg -i /tmp/pylon/*.deb) \\\n    && rm -rf /tmp/pylon \\\n    && rm -rf /opt/pylon/share /opt/pylon/bin \\\n              /opt/pylon/lib/pylonCXP \\\n              /opt/pylon/lib/pylondataprocessingplugins \\\n              /opt/pylon/lib/dataprocessingpluginsb \\\n              /opt/pylon/lib/pylonviewer \\\n              /opt/pylon/lib/Qt \\\n              /opt/pylon/lib/gentlproducer \\\n    && test -d /opt/pylon/lib",
      note: "Only the build pieces survive: headers + the libs that the #cgo flags expect (-I/opt/pylon/include, -L/opt/pylon/lib). Pylon\u2019s viewer, Qt and data-processing baggage is deleted. The || fallback fixes broken deb dependencies before retrying."
    },
    {
      title: "miniopencv",
      sub: "COPY tarball \u2192 /opt/miniopencv",
      code: "COPY opencv-tarball/ /tmp/opencv-tarball/\nRUN mkdir -p /opt/miniopencv \\\n    && tar -xzf /tmp/opencv-tarball/opencv-minimal-*.tar.gz \\\n        -C /opt/miniopencv \\\n    && rm -rf /tmp/opencv-tarball",
      note: "The tarball built in \u00a72.3 (top-level install/ directory) lands at /opt/miniopencv \u2014 exactly the layout the #cgo flags in internal/miniopencv/miniopencv.go expect: install/include/opencv4 headers and install/lib/libopencv_*.so.406."
    },
    {
      title: "Cilika camera kit",
      sub: "COPY cilikacam \u2192 /opt",
      code: "COPY cilikacam-tarball/ /tmp/cilikacam-tarball/\nRUN tar -xzf /tmp/cilikacam-tarball/cilikacam.tar.gz -C /opt \\\n    && rm -rf /tmp/cilikacam-tarball",
      note: "Provides libcilikacam.so + header at /opt/cilikacam/linux/x64 \u2014 matching the cgo paths in internal/camera/cilikacam. This is the alternative camera backend Detect() picks when the kit is present."
    },
    {
      title: "Runtime environment",
      sub: "ENV LD_LIBRARY_PATH \u00b7 WORKDIR /src",
      code: "ENV LD_LIBRARY_PATH=/opt/pylon/lib\n\nWORKDIR /src\n\nCMD [\"bash\"]",
      note: "CI mounts the repository at /src and runs linux-setup/build-linux-deb.sh inside this image. LD_LIBRARY_PATH points at Pylon so the build-time linking (and ldd closure walk) resolves everything."
    }
  ];

  var dockRoot = LC.$("#dockerStack");
  if (dockRoot) {
    var stack = LC.el("div", "docker-stack");
    LAYERS.forEach(function (lay, i) {
      var l = LC.el("div", "layer");
      l.innerHTML =
        '<div class="layer-head"><span class="layer-idx">L' + (i + 1) + "</span>" +
        '<div><div class="layer-title">' + LC.esc(lay.title) + "</div>" +
        '<div class="layer-sub">' + LC.esc(lay.sub) + "</div></div></div>" +
        '<div class="layer-body"><div class="layer-inner">' +
        '<p class="layer-note">' + lay.note + "</p><pre><code>" + LC.esc(lay.code) + "</code></pre>" +
        "</div></div>";
      l.querySelector(".layer-head").addEventListener("click", function () {
        l.classList.toggle("open");
      });
      LC.highlight(l.querySelector("code"));
      stack.appendChild(l);
    });
    dockRoot.appendChild(stack);
  }

  /* ============================================================
     2.5 — DEB WALKTHROUGH (7 steps + package tree)
     ============================================================ */

  var DEB_STEPS = [
    {
      title: "Build the Go application",
      echo: "[1/7] Building Go application\u2026",
      desc: "CGO is enabled with Pylon\u2019s include/lib paths, and the linker gets a " +
            "<strong>RUNPATH of $ORIGIN/../lib</strong> \u2014 the binary will look for its " +
            "bundled libraries relative to its own location, so /opt/livecontrol/lib works without " +
            "any system-wide setup. -trimpath and -ldflags \"-s -w\" shrink and clean the binary.",
      code: "export CGO_ENABLED=1\nexport CGO_CPPFLAGS=\"-I/opt/pylon/include\"\nexport CGO_LDFLAGS='-L/opt/pylon/lib -Wl,-rpath,$ORIGIN/../lib'\n\ngo build -mod=readonly -trimpath -ldflags=\"-s -w\" \\\n    -o $PKG_DIR/opt/livecontrol/bin/livecontrol ./cmd",
      tree: ["bin"]
    },
    {
      title: "Collect shared library dependencies",
      echo: "[2/7] Collecting shared library dependencies\u2026",
      desc: "walk_closure does a breadth-first walk of the binary\u2019s <code>ldd</code> graph " +
            "(RUNPATH is not inherited transitively, so every dependency is re-resolved with " +
            "LD_LIBRARY_PATH including miniopencv). Everything that is not a known system library " +
            "\u2014 libc, libm, GL/X11, libstdc++\u2026 \u2014 is copied into the package\u2019s lib dir.",
      code: "while IFS= read -r p; do\n    cp -L \"$p\" \"$LIBDIR/$(basename $p)\"\ndone < <(\n    walk_closure \"$BIN\" \\\n      | grep -vE \"$EXCLUDE_RE\" \\\n      | sort -u\n)\n\necho \"Bundled $count shared libraries.\"",
      tree: ["lib"]
    },
    {
      title: "Pylon + Cilika runtimes, udev rules, postinst",
      echo: "[3/7] Copying Pylon runtime libraries\u2026",
      desc: "A fixed list of 16 Pylon .so files (USB + GigE + camera emulator transport layers) plus " +
            "libcilikacam.so are copied from /opt. Then two udev rules and a postinst script are " +
            "written \u2014 they give every desktop user access to the camera and the stage serial " +
            "port (details in \u00a72.6).",
      code: "PYLON_LIBS=( libpylonc.so.10 libpylonbase.so.12 \u2026 libpylon_TL_usb.so \u2026 )\nfor f in \"${PYLON_LIBS[@]}\"; do\n    cp -L \"$PYLON_LIB/$f\" \"$LIBDIR/$f\"\ndone\n\ncp -L /opt/cilikacam/linux/x64/libcilikacam.so \"$LIBDIR/\"\n\ncat > $PKG_DIR/usr/lib/udev/rules.d/70-cilika-sdkcam.rules <<'EOF'\nSUBSYSTEM==\"usb\", ATTRS{idVendor}==\"0547\", MODE=\"0666\", TAG+=\"uaccess\"\nEOF",
      tree: ["pylonlib", "udev"]
    },
    {
      title: "Verify every dependency resolves",
      echo: "[4/7] Checking shared library dependencies\u2026",
      desc: "A safety gate: run ldd again with the package\u2019s lib dir on the path and fail the " +
            "build if anything reports \u201cnot found\u201d. Better to break CI than to ship a deb " +
            "that won\u2019t start on the target machine.",
      code: "if LD_LIBRARY_PATH=\"$LIBDIR\" ldd \"$BIN\" | grep -q \"not found\"; then\n    echo \"ERROR: Missing shared library dependencies:\" >&2\n    LD_LIBRARY_PATH=\"$LIBDIR\" ldd \"$BIN\" | grep \"not found\" >&2\n    exit 1\nfi",
      tree: []
    },
    {
      title: "Copy application assets",
      echo: "[5/7] Copying application assets\u2026",
      desc: "The machine configuration INPUT/data_move.json ships with the app under /opt/livecontrol, " +
            "and the logo becomes the icon in /usr/share/pixmaps (referenced by the desktop entry).",
      code: "cp INPUT/data_move.json $PKG_DIR/opt/livecontrol/INPUT/\ncp internal/gui/component/micalys-logo.png \\\n    $PKG_DIR/usr/share/pixmaps/livecontrol.png",
      tree: ["input", "icon"]
    },
    {
      title: "Launcher + desktop entry",
      echo: "[6/7] Creating application launcher\u2026",
      desc: "The /usr/local/bin/livecontrol wrapper sets INPUT_FOLDER and a per-user DATA_FOLDER " +
            "(~/.local/share/LiveControl), prepends the bundled libs to LD_LIBRARY_PATH and " +
            "exec\u2019s the real binary. The .desktop file puts LiveControl in the applications " +
            "menu with its icon.",
      code: "cat > $PKG_DIR/usr/local/bin/livecontrol <<'EOF'\n#!/bin/sh\nDATA=\"$HOME/.local/share/LiveControl\"\nmkdir -p \"$DATA\"\nexport INPUT_FOLDER=/opt/livecontrol/INPUT\nexport DATA_FOLDER=\"$DATA\"\nexport LD_LIBRARY_PATH=\"/opt/livecontrol/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}\"\nexec /opt/livecontrol/bin/livecontrol \"$@\"\nEOF\nchmod 755 $PKG_DIR/usr/local/bin/livecontrol",
      tree: ["launcher", "desktop"]
    },
    {
      title: "Build the package",
      echo: "[7/7] Creating Debian package\u2026",
      desc: "dpkg-deb assembles everything into livecontrol_<version>_amd64.deb. The Depends line " +
            "lists the system libraries that are NOT bundled \u2014 apt installs them from the " +
            "target\u2019s own repos. The version comes from the git tag (v1.2.0 \u2192 1.2.0).",
      code: "cat > $PKG_DIR/DEBIAN/control <<EOF\nPackage: livecontrol\nVersion: $VERSION\nArchitecture: amd64\nDepends: libgl1, libstdc++6, libx11-6, libxrandr2, libxi6, libxcursor1, \\\n         libxinerama1, libxxf86vm1, libjpeg-turbo8, libopenjp2-7, ffmpeg\nDescription: Go + Fyne vision app with Basler, OpenCV, and FFmpeg\nEOF\n\ndpkg-deb --root-owner-group --build \"$PKG_DIR\" \"$OUTPUT_FILE\"",
      tree: ["control"]
    }
  ];

  var TREE = {
    dirs: [
      { id: "root", label: "livecontrol_1.2.0_amd64/", cls: "pt-dir", steps: [], depth: 0 },
      { id: "debian", label: "DEBIAN/", cls: "pt-dir", steps: [], depth: 1 },
      { id: "control", label: "control \u2014 package metadata + Depends", cls: "pt-file", steps: ["control"], depth: 2 },
      { id: "postinst", label: "postinst \u2014 udev reload + trigger", cls: "pt-file", steps: ["udev"], depth: 2 },
      { id: "opt", label: "opt/livecontrol/", cls: "pt-dir", steps: [], depth: 1 },
      { id: "bin", label: "bin/livecontrol \u2014 the Go binary", cls: "pt-file", steps: ["bin"], depth: 2 },
      { id: "lib", label: "lib/ \u2014 21 bundled .so (OpenCV + Pylon + Cilika)", cls: "pt-dir", steps: ["lib", "pylonlib"], depth: 2 },
      { id: "input", label: "INPUT/data_move.json \u2014 machine config", cls: "pt-file", steps: ["input"], depth: 2 },
      { id: "usr", label: "usr/", cls: "pt-dir", steps: [], depth: 1 },
      { id: "launcher", label: "local/bin/livecontrol \u2014 wrapper script", cls: "pt-file", steps: ["launcher"], depth: 2 },
      { id: "udev", label: "lib/udev/rules.d/70-cilika-*.rules \u00d7 2", cls: "pt-file", steps: ["udev"], depth: 2 },
      { id: "desktop", label: "share/applications/livecontrol.desktop", cls: "pt-file", steps: ["desktop"], depth: 2 },
      { id: "icon", label: "share/pixmaps/livecontrol.png", cls: "pt-file", steps: ["icon"], depth: 2 }
    ]
  };

  var debRoot = LC.$("#debWalk");
  if (debRoot) {
    var dState = { step: 0 };

    var chips = LC.el("div", "deb-steps");
    var chipEls = [];
    DEB_STEPS.forEach(function (st, i) {
      var c = LC.el("button", "deb-step-chip", (i + 1) + " \u00b7 " + LC.esc(st.title));
      c.addEventListener("click", function () { setStep(i); });
      chips.appendChild(c);
      chipEls.push(c);
    });

    var dControls = LC.el("div", "flow-controls");
    var dPrev = LC.el("button", "btn", "\u2190 Prev");
    var dNext = LC.el("button", "btn primary", "Next step \u2192");
    dControls.appendChild(dPrev);
    dControls.appendChild(dNext);

    var grid = LC.el("div", "deb-grid");
    var left = LC.el("div", "deb-step-panel");
    var descBox = LC.el("div", "deb-desc");
    var codeTerm = LC.el("div", "terminal");
    codeTerm.innerHTML =
      '<div class="terminal-bar"><span class="dot r"></span><span class="dot y"></span>' +
      '<span class="dot g"></span><span class="terminal-title">build-linux-deb.sh</span></div>';
    var codePre = LC.el("pre");
    var codeEl = LC.el("code");
    codePre.appendChild(codeEl);
    codeTerm.appendChild(codePre);
    left.appendChild(descBox);
    left.appendChild(codeTerm);

    var treeBox = LC.el("div", "ptree");
    var treeUl = LC.el("ul");
    TREE.dirs.forEach(function (d) {
      var li = LC.el("li");
      li.setAttribute("data-tree", d.steps.join(","));
      var pad = "";
      for (var i = 0; i < d.depth; i++) pad += "\u00a0\u00a0\u00a0\u00a0";
      li.innerHTML = '<span class="' + d.cls + '">' + pad + LC.esc(d.label) + "</span>";
      if (d.depth === 0) treeUl.appendChild(li);
      else treeUl.appendChild(li);
    });
    treeBox.appendChild(treeUl);
    var treeFoot = LC.el("p", null,
      "Everything green travels <strong>inside</strong> the .deb \u2014 the target machine " +
      "needs no OpenCV, no Pylon, no Go.");
    treeFoot.style.cssText = "margin:12px 0 0;font-size:12.5px;color:var(--muted)";
    treeBox.appendChild(treeFoot);

    grid.appendChild(left);
    grid.appendChild(treeBox);

    debRoot.appendChild(chips);
    debRoot.appendChild(dControls);
    debRoot.appendChild(grid);

    function setStep(i) {
      dState.step = Math.max(0, Math.min(DEB_STEPS.length - 1, i));
      var st = DEB_STEPS[dState.step];

      chipEls.forEach(function (c, j) {
        c.classList.toggle("current", j === dState.step);
        c.classList.toggle("done", j < dState.step);
      });

      descBox.innerHTML =
        '<span class="echo">' + LC.esc(st.echo) + "</span>" +
        "<h4>" + (dState.step + 1) + "/7 \u00b7 " + LC.esc(st.title) + "</h4>" +
        "<p>" + st.desc + "</p>";

      codeEl.textContent = st.code;
      LC.highlight(codeEl);

      LC.$$("[data-tree]", treeBox).forEach(function (li) {
        var steps = li.getAttribute("data-tree").split(",").filter(Boolean);
        var hot = st.tree.some(function (t) { return steps.indexOf(t) !== -1; });
        li.classList.toggle("hot", hot);
      });

      dPrev.disabled = dState.step === 0;
      dNext.disabled = dState.step === DEB_STEPS.length - 1;
    }

    dPrev.addEventListener("click", function () { setStep(dState.step - 1); });
    dNext.addEventListener("click", function () { setStep(dState.step + 1); });

    setStep(0);
  }

  /* ============================================================
     2.6 — UDEV RULES
     ============================================================ */

  var DEVICES = [
    {
      icon: "\ud83d\udcf7",
      title: "Cilika USB camera",
      sub: "SUBSYSTEM usb \u00b7 vendor id 0547",
      dev: "/dev/bus/usb/001/\u2026",
      without: "root:root, no read/write for regular users",
      deny: "CILIKA_ERR_PERMISSION \u2014 the app cannot open the camera unless run as root",
      rule: 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0547", MODE="0666", TAG+="uaccess"',
      okNote: "MODE 0666 grants access on any machine; the uaccess tag additionally lets systemd-logind hand the device to whoever is logged into the desktop session \u2014 a newly created user needs no group membership at all."
    },
    {
      icon: "\ud83d\udd27",
      title: "Stage controller (serial)",
      sub: "SUBSYSTEM tty \u00b7 vendor 0483 \u00b7 product 5740 (STMicro VCP, cdc_acm)",
      dev: "/dev/ttyACM0",
      without: "root:dialout 0660 \u2014 only members of the dialout group can open it",
      deny: "\u201cserial connection failed: permission denied\u201d \u2014 the old fix was sudo usermod -aG dialout $USER + re-login",
      rule: 'SUBSYSTEM=="tty", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="5740", MODE="0666", TAG+="uaccess"',
      okNote: "Installed at package level (70-cilika-stage-serial.rules) so a fresh target PC works out of the box \u2014 the same rule the kit\u2019s install script used to copy by hand."
    }
  ];

  var udevRoot = LC.$("#udevWidget");
  if (udevRoot) {
    var rulesOn = true;

    var utbar = LC.el("div", "seg-toggle");
    var uOff = LC.el("button", null, "\u2716 Rules not installed");
    var uOn = LC.el("button", null, "\u2714 Rules installed (the deb does this)");
    utbar.appendChild(uOff);
    utbar.appendChild(uOn);

    var grid = LC.el("div", "udev-grid");
    var cards = [];

    DEVICES.forEach(function (dv) {
      var c = LC.el("div", "device-card");
      c.innerHTML =
        '<div class="device-head"><span class="device-icon">' + dv.icon + "</span>" +
        "<div><h4>" + LC.esc(dv.title) + "</h4><small>" + LC.esc(dv.sub) + " \u00b7 " + LC.esc(dv.dev) + "</small></div></div>" +
        '<div class="perm-row"><span class="st"></span><span class="perm-txt"></span></div>' +
        '<p class="device-note"></p>' +
        '<div class="device-rule">' + LC.esc(dv.rule) + "</div>";
      grid.appendChild(c);
      cards.push({ el: c, data: dv });
    });

    var post = LC.el("div", "terminal udev-postinst");
    post.innerHTML =
      '<div class="terminal-bar"><span class="dot r"></span><span class="dot y"></span>' +
      '<span class="dot g"></span><span class="terminal-title">DEBIAN/postinst \u2014 applies rules without a replug</span></div>' +
      "<pre><code>if [ \"$1\" = \"configure\" ]; then\n    if command -v udevadm >/dev/null 2>&1; then\n        udevadm control --reload-rules || true\n        udevadm trigger --subsystem-match=usb --subsystem-match=tty || true\n    fi\nfi</code></pre>";
    LC.highlight(post.querySelector("code"));

    var note = LC.el("p", null,
      "udev only acts when a device <em>appears</em> \u2014 hardware already plugged in during the " +
      "install keeps its old permissions until postinst re-triggers it. Both steps are guarded " +
      "(<code>|| true</code>) so an install never fails on a machine without udev, e.g. a container.");
    note.style.cssText = "margin:10px 0 0;font-size:13px;color:var(--muted)";

    udevRoot.appendChild(utbar);
    udevRoot.appendChild(LC.el("div")).style.height = "14px";
    udevRoot.appendChild(grid);
    udevRoot.appendChild(post);
    udevRoot.appendChild(note);

    function render() {
      uOn.classList.toggle("active", rulesOn);
      uOff.classList.toggle("active", !rulesOn);
      cards.forEach(function (c) {
        var el = c.el, d = c.data;
        el.classList.toggle("ok", rulesOn);
        el.classList.toggle("deny", !rulesOn);
        var row = el.querySelector(".perm-row");
        var txt = el.querySelector(".perm-txt");
        var st = el.querySelector(".st");
        var noteP = el.querySelector(".device-note");
        if (rulesOn) {
          st.textContent = "\u2705";
          txt.textContent = "0666 + uaccess \u2014 any logged-in user can open it";
          noteP.textContent = d.okNote;
          noteP.style.color = "";
        } else {
          st.textContent = "\u26d4";
          txt.textContent = d.without;
          noteP.textContent = d.deny;
          noteP.style.color = "var(--rose)";
        }
      });
    }

    uOn.addEventListener("click", function () { rulesOn = true; render(); });
    uOff.addEventListener("click", function () { rulesOn = false; render(); });
    render();
  }

})();
