/* Live video. A single element moves between screens so only one stream is open. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { byId } = ui;

  // Every iOS browser is WebKit, which keeps MJPEG connections open after the image
  // is removed. Stopping and restarting there would pile up connections.
  const isWebKit =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Safari/.test(navigator.userAgent) &&
      !/Chrome|Chromium|Android/.test(navigator.userAgent));

  const card = byId("webcam");
  const frame = byId("webcam-frame");
  const message = byId("webcam-message");
  const picker = byId("webcam-select");
  const fullscreenButton = byId("webcam-fullscreen");

  let cameras = [];
  let camera = null;
  let active = null;
  let stopTimer = null;
  let hiddenSince = null;
  let hlsLoader = null;

  // Returns "mjpeg", "hls", "webrtc", or null for an unusable address.
  function getStreamType(address) {
    let url;
    try {
      url = new URL(address, window.location.href);
    } catch (error) {
      return null;
    }
    if (/^webrtcs?:$/.test(url.protocol)) return "webrtc";
    if (!/^https?:$/.test(url.protocol)) return null;
    return url.pathname.toLowerCase().endsWith(".m3u8") ? "hls" : "mjpeg";
  }

  function showMessage(text) {
    ui.setText(message, text);
  }

  function loadHls() {
    if (window.Hls) return Promise.resolve();
    hlsLoader ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = ui.config.hlsUrl;
      script.onload = resolve;
      script.onerror = () => {
        hlsLoader = null;
        reject(new Error("hls.js could not be loaded"));
      };
      document.head.append(script);
    });
    return hlsLoader;
  }

  function createMedia(tag) {
    const media = document.createElement(tag);
    const flips = `${camera.flipH ? " scaleX(-1)" : ""}${camera.flipV ? " scaleY(-1)" : ""}`;
    media.style.transform = `${camera.rotate90 ? "rotate(-90deg)" : ""}${flips}`;
    if (tag === "video") {
      media.muted = true;
      media.autoplay = true;
      media.playsInline = true;
      media.addEventListener("playing", () => showMessage(""));
    } else {
      media.alt = "Live video of the printer";
    }
    return media;
  }

  function startMjpeg(session, bustCache) {
    const image = createMedia("img");
    let address = camera.compat.stream;
    if (bustCache || camera.compat.cacheBuster) {
      address += `${address.includes("?") ? "&" : "?"}_=${Date.now()}`;
    }
    image.addEventListener("load", () => showMessage(""));
    image.addEventListener("error", () => {
      if (active === session) showMessage("Video unavailable. Tap reload to try again.");
    });
    image.src = address;
    session.media = image;
    session.stop = () => image.removeAttribute("src");
    frame.replaceChildren(image);
  }

  async function startHls(session) {
    const video = createMedia("video");
    session.media = video;
    session.stop = () => video.removeAttribute("src");
    frame.replaceChildren(video);

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.addEventListener("error", () => {
        if (active === session)
          showMessage("Video unavailable. Tap reload to try again.");
      });
      video.src = camera.compat.stream;
      return;
    }

    const address = camera.compat.stream;
    await loadHls();
    if (active !== session) return;
    if (!window.Hls.isSupported()) throw new Error("HLS is not supported");
    const hls = new window.Hls();
    session.stop = () => hls.destroy();
    hls.on(window.Hls.Events.ERROR, (event, data) => {
      if (data.fatal && active === session) {
        showMessage("Video unavailable. Tap reload to try again.");
      }
    });
    hls.loadSource(address);
    hls.attachMedia(video);
  }

  // Same offer/answer exchange as OctoPrint's classic webcam plugin.
  async function startWebRtc(session) {
    const video = createMedia("video");
    session.media = video;
    frame.replaceChildren(video);

    const servers = camera.compat.streamWebrtcIceServers;
    const address = `http${camera.compat.stream.slice("webrtc".length)}`;
    const connection = new RTCPeerConnection(
      servers?.length ? { iceServers: [{ urls: servers }] } : {},
    );
    session.stop = () => connection.close();
    connection.addEventListener("track", (event) => {
      if (event.track.kind === "video") video.srcObject = event.streams[0];
    });
    connection.addEventListener("connectionstatechange", () => {
      if (connection.connectionState === "failed" && active === session) {
        showMessage("Video unavailable. Tap reload to try again.");
      }
    });
    connection.addTransceiver("video", { direction: "recvonly" });
    connection.addTransceiver("audio", { direction: "recvonly" });
    await connection.setLocalDescription(await connection.createOffer());
    await new Promise((resolve) => {
      const check = () => {
        if (connection.iceGatheringState === "complete") resolve();
      };
      connection.addEventListener("icegatheringstatechange", check);
      check();
    });
    if (active !== session) return;
    const { sdp, type } = connection.localDescription;
    const response = await fetch(address, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ sdp, type }),
    });
    if (!response.ok) throw new Error(`WebRTC server answered ${response.status}`);
    const answer = await response.json();
    if (active === session) await connection.setRemoteDescription(answer);
  }

  function stop() {
    if (!active) return;
    const session = active;
    active = null;
    session.stop?.();
    frame.replaceChildren();
  }

  function start(bustCache) {
    stop();
    const type = getStreamType(camera.compat.stream);
    frame.dataset.ratio = camera.compat.streamRatio;
    frame.dataset.rotated = Boolean(camera.rotate90);
    if (!type) {
      showMessage("The stream address is not valid. Check the webcam settings.");
      return;
    }
    const session = { type, media: null, stop: null };
    active = session;
    showMessage("Loading video…");
    const starters = { mjpeg: startMjpeg, hls: startHls, webrtc: startWebRtc };
    Promise.resolve()
      .then(() => starters[type](session, bustCache))
      .catch((error) => {
        console.error("Webcam:", error);
        if (active === session) {
          showMessage("Video unavailable. Tap reload to try again.");
        }
      });
  }

  function setFullscreen(isFullscreen) {
    document.body.classList.toggle("is-webcam-fullscreen", isFullscreen);
    fullscreenButton.setAttribute("aria-pressed", isFullscreen);
    fullscreenButton.setAttribute(
      "aria-label",
      isFullscreen ? "Leave full screen" : "Full screen",
    );
  }

  // Shows the video inside the given slot, reusing a running stream.
  function show(slot) {
    clearTimeout(stopTimer);
    if (!camera) return;
    if (card.parentElement !== slot) slot.append(card);
    if (!active) start(false);
    // Moving a video element in the document pauses it.
    else active.media?.play?.().catch(() => {});
  }

  // Closes the stream after a delay, so brief detours do not reconnect.
  function hide() {
    setFullscreen(false);
    clearTimeout(stopTimer);
    if (!active || (isWebKit && active.type === "mjpeg")) return;
    stopTimer = setTimeout(stop, (camera?.compat.streamTimeout || 5) * 1000);
  }

  function showInCurrentView() {
    const slot = ui.findSlot("[data-webcam-slot]");
    if (slot) show(slot);
    else hide();
  }

  // Applies OctoPrint's webcam settings, restarting only when the camera changed.
  function configure(settings) {
    cameras = settings?.webcamEnabled
      ? (settings.webcams || []).filter((item) => item.compat?.stream)
      : [];
    const wanted = ui.readPreference("shadcnUiCamera", settings?.defaultWebcam);
    const next =
      cameras.find((item) => item.name === wanted) ||
      cameras.find((item) => item.name === settings?.defaultWebcam) ||
      cameras[0] ||
      null;

    picker.replaceChildren(
      ...cameras.map((item) =>
        ui.createElement("option", { value: item.name }, item.displayName),
      ),
    );
    picker.hidden = cameras.length < 2;
    if (next) picker.value = next.name;

    const hasChanged = JSON.stringify(next) !== JSON.stringify(camera);
    camera = next;
    card.hidden = !camera;
    if (!hasChanged) return;
    stop();
    if (camera) showInCurrentView();
    else setFullscreen(false);
  }

  picker.addEventListener("change", () => {
    ui.writePreference("shadcnUiCamera", picker.value);
    camera = cameras.find((item) => item.name === picker.value);
    start(false);
  });
  byId("webcam-refresh").addEventListener("click", () => start(true));
  fullscreenButton.addEventListener("click", () =>
    setFullscreen(!document.body.classList.contains("is-webcam-fullscreen")),
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setFullscreen(false);
  });

  document.addEventListener("visibilitychange", () => {
    if (!camera) return;
    if (document.hidden) {
      hiddenSince = Date.now();
      hide();
      return;
    }
    // Phones cut streams of background tabs, leaving a frozen picture behind.
    const wasAway = hiddenSince && Date.now() - hiddenSince > 5000;
    hiddenSince = null;
    if (wasAway && active) stop();
    showInCurrentView();
  });

  ui.webcam = { configure, showInCurrentView };
})();
