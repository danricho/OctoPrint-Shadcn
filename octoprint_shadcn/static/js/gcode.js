/* G-code viewer, on its own screen and on the Status screen. Drives the engine of
   OctoPrint's bundled GCode Viewer plugin. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId } = ui;
  const pixelRatio = window.devicePixelRatio || 1;
  // The worker cannot report a broken download, so long silence counts as failure.
  const stallTimeout = 60000;
  const defaultOptions = {
    showMoves: true,
    showRetracts: true,
    showHead: true,
    showPreviousLayer: false,
    showCurrentLayer: false,
    showNextLayer: false,
    centerViewport: false,
    zoomInOnModel: false,
  };

  const viewer = byId("gcode-viewer");
  const expander = byId("gcode-expander");
  const canvas = byId("gcode-canvas");
  const layerSlider = byId("gcode-layer");
  const commandSlider = byId("gcode-command");
  const followSwitch = byId("gcode-follow");
  const optionInputs = [...document.querySelectorAll("[data-gcode-option]")];

  let status = "empty";
  let fileKey = null;
  let engineLoader = null;
  let loadCount = 0;
  let stallTimer = null;
  let shownPosition = "";
  // The command drawn while following a print, or null for a whole layer.
  let followedCommand = null;
  let options = readOptions();

  function readOptions() {
    try {
      const saved = JSON.parse(ui.readPreference("shadcnUiGcode", "{}"));
      return { ...defaultOptions, ...saved };
    } catch (error) {
      return { ...defaultOptions };
    }
  }

  function saveOptions() {
    ui.writePreference("shadcnUiGcode", JSON.stringify(options));
    optionInputs.forEach((input) => {
      input.checked = options[input.dataset.gcodeOption];
    });
  }

  // ~~ Engine

  function loadScript(address) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = address;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(new Error(`${address} could not be loaded`));
      };
      document.head.append(script);
    });
  }

  // Fetches the engine on first use, in order because later files need earlier ones.
  function loadEngine() {
    engineLoader ??= (async () => {
      for (const address of ui.config.gcodeViewer.scripts) await loadScript(address);
      // The engine only asks Modernizr about WebGL, for a 3D mode that is not used.
      window.Modernizr ??= { webgl: true };
      window.GCODE_WORKER = ui.config.gcodeViewer.worker;
    })().catch((error) => {
      engineLoader = null;
      throw error;
    });
    return engineLoader;
  }

  function getBed() {
    const volume = state.profile?.volume;
    if (!volume?.width || !volume?.depth) return { x: 200, y: 200 };
    const isCircular = volume.formFactor === "circular";
    return {
      x: isCircular ? undefined : volume.width,
      y: isCircular ? undefined : volume.depth,
      r: isCircular ? volume.width / 2 : undefined,
      circular: isCircular,
      centeredOrigin: isCircular || volume.origin === "center",
    };
  }

  function getToolOffsets() {
    const extruder = state.profile?.extruder;
    if (!extruder?.offsets || extruder.sharedNozzle) return [];
    return extruder.offsets.map(([x, y]) => ({ x, y }));
  }

  // Starts a fresh worker, which also abandons a file that is still being read.
  function startEngine() {
    const { GCODE } = window;
    if (GCODE.ui.worker) {
      GCODE.ui.worker.terminate();
    } else {
      // The engine takes its resolution from the canvas once, before the first drawing.
      const size = Math.round(byId("gcode-frame").clientWidth) || 360;
      canvas.width = size;
      canvas.height = size;
    }
    const bed = getBed();
    const viewerSettings = state.settings?.plugins?.gcodeviewer || {};
    GCODE.ui.init({
      container: "#gcode-canvas",
      bed,
      bedZ: state.settings?.gcodeAnalysis?.bedZ || 0,
      toolOffsets: getToolOffsets(),
      onProgress: showProgress,
      onModelLoaded: showModel,
      onLayerSelected: showLayer,
    });
    GCODE.ui.updateOptions({
      renderer: {
        ...options,
        bed,
        moveModel: false,
        chromeArcFix: true,
        extrusionWidth: pixelRatio,
        onInternalOptionChange: adoptOptions,
      },
      reader: {
        purgeEmptyLayers: true,
        ignoreOutsideBed: true,
        g90InfluencesExtruder: Boolean(state.settings?.feature?.g90InfluencesExtruder),
        alwaysCompress: Boolean(viewerSettings.alwaysCompress),
        compressionSizeThreshold: viewerSettings.compressionSizeThreshold || 0,
      },
    });
    GCODE.ui.clear();
  }

  // Panning and zooming by hand switches off the automatic view options.
  function adoptOptions(changed) {
    ["centerViewport", "zoomInOnModel"].forEach((key) => {
      if (key in changed) options[key] = changed[key];
    });
    saveOptions();
  }

  // The options can be changed before the first file has loaded the engine.
  function applyOptions() {
    if (window.GCODE?.ui?.worker) window.GCODE.ui.updateOptions({ renderer: options });
  }

  // ~~ Loading

  function showMessage(text, action) {
    byId("gcode-overlay").hidden = !text;
    byId("gcode-message").textContent = text;
    byId("gcode-load").hidden = !action;
    byId("gcode-load").textContent = action || "";
  }

  function setStatus(nextStatus) {
    status = nextStatus;
    clearTimeout(stallTimer);
    const isReady = status === "ready";
    byId("gcode-controls").disabled = !isReady;
    byId("gcode-info").hidden = !isReady;
    byId("gcode-reload").disabled = !isReady;
    if (!isReady) byId("gcode-layer-text").textContent = "–";
  }

  function fail(text) {
    loadCount += 1;
    setStatus("failed");
    showMessage(text, "Try again");
  }

  function watchForStall() {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      window.GCODE?.ui?.worker?.terminate();
      fail("The file could not be read.");
    }, stallTimeout);
  }

  function showProgress(type, percentage) {
    if (status !== "loading" || !type || type === "done") return;
    watchForStall();
    showMessage(`Reading G-code… ${Math.round(percentage || 0)}%`);
  }

  async function load() {
    const file = state.job.file;
    loadCount += 1;
    const count = loadCount;
    setStatus("loading");
    showMessage("Loading…");
    let details;
    try {
      [details] = await Promise.all([
        OctoPrint.files.get(file.origin, file.path),
        loadEngine(),
      ]);
    } catch (error) {
      console.error("G-code viewer:", error);
      if (count === loadCount) fail("The file could not be loaded.");
      return;
    }
    if (count !== loadCount) return;
    if (!details?.refs?.download) {
      setStatus("unavailable");
      showMessage("OctoPrint cannot download this file, so it cannot be shown.");
      return;
    }
    startEngine();
    watchForStall();
    window.GCODE.gCodeReader.loadFile({
      url: details.refs.download,
      storage: file.origin,
      path: file.path,
      size: file.size,
      skipUntil: state.settings?.plugins?.gcodeviewer?.skipUntilThis || undefined,
    });
  }

  function isLargeFile(size) {
    const limits = state.settings?.plugins?.gcodeviewer || {};
    const isPhone = matchMedia("(pointer: coarse)").matches;
    const megabyte = 1024 * 1024;
    return (
      size > (limits.sizeThreshold ?? 20 * megabyte) ||
      (isPhone && size > (limits.mobileSizeThreshold ?? 2 * megabyte))
    );
  }

  // ~~ Drawing

  // Moves a slider and the fill Basecoat draws from a custom property.
  function setSlider(slider, value, maximum) {
    if (slider.max !== String(maximum)) slider.max = maximum;
    if (slider.value !== String(value)) slider.value = value;
    const percent = maximum > 0 ? (value / maximum) * 100 : 0;
    const fill = `${percent}%`;
    if (slider.style.getPropertyValue("--slider-value") !== fill) {
      slider.style.setProperty("--slider-value", fill);
    }
  }

  function showModel(model) {
    if (!model) return;
    if (!model.layersActive) {
      fail("The file could not be read, or it has no printable layers.");
      return;
    }
    setStatus("ready");
    showMessage("");
    setSlider(layerSlider, 0, model.layersActive - 1);
    const size = [model.width, model.depth, model.height].map((value) =>
      value.toFixed(1),
    );
    byId("gcode-size").textContent = `${size.join(" × ")} mm`;
    byId("gcode-layer-height").textContent = Number.isFinite(model.layerHeight)
      ? `${model.layerHeight.toFixed(2)} mm`
      : "–";
    byId("gcode-print-time").textContent = ui.formatDuration(model.printTime);
    byId("gcode-layer-count").textContent = model.layersPrinted;
    // The engine draws the first layer right after this callback.
    shownPosition = "";
    queueMicrotask(update);
  }

  function showLayer(layer) {
    if (!layer || status !== "ready") return;
    const { number, height, commands, filament, printTime } = layer;
    const lastLayer = Number(layerSlider.max);
    setSlider(layerSlider, number, lastLayer);
    setSlider(commandSlider, followedCommand ?? commands - 1, commands - 1);
    ui.setText(
      byId("gcode-layer-text"),
      `${number + 1} of ${lastLayer + 1} · Z ${height} mm`,
    );
    byId("gcode-previous").disabled = number <= 0;
    byId("gcode-next").disabled = number >= lastLayer;
    ui.setText(byId("gcode-commands"), commands);
    ui.setText(byId("gcode-layer-time"), ui.formatDuration(printTime));
    const lengths = (filament || [])
      .filter((length) => length !== undefined)
      .map((length) => `${length.toFixed(1)} mm`);
    ui.setText(byId("gcode-filament"), lengths.join(", ") || "–");
  }

  function selectLayer(number) {
    followSwitch.checked = false;
    const last = Number(layerSlider.max);
    window.GCODE.ui.changeSelectedLayer(Math.min(last, Math.max(0, number)));
  }

  function selectCommand(number) {
    followSwitch.checked = false;
    window.GCODE.ui.changeSelectedCommands(Number(layerSlider.value), 0, number);
  }

  // Draws everything up to the given share of the file.
  function showPercentage(percentage) {
    const { GCODE } = window;
    const position = GCODE.gCodeReader.getCmdIndexForPercentage(percentage);
    if (!position) return;
    const key = `${position.layer}:${position.cmd}`;
    if (key === shownPosition) return;
    shownPosition = key;
    GCODE.renderer.render(position.layer, 0, position.cmd);
    followedCommand = position.cmd;
    GCODE.ui.updateLayerInfo(position.layer);
    followedCommand = null;
  }

  // Moves the viewer into a screen in sight, preferring its own over the Status screen.
  // Without a slot in sight it stays where it is.
  function showInCurrentView() {
    if (!viewer) return;
    const isOwnScreen = state.views.includes("gcode");
    const slot = isOwnScreen
      ? document.querySelector('[data-view="gcode"] [data-gcode-slot]')
      : ui.findSlot("[data-gcode-slot]");
    if (slot && viewer.parentElement !== slot) slot.append(viewer);
    expander.hidden = isOwnScreen;
  }

  // The viewer rests behind the full-screen video and in the collapsed expander.
  function isShown() {
    if (document.body.classList.contains("is-webcam-fullscreen")) return false;
    if (state.views.includes("gcode")) return true;
    return state.views.includes("status") && expander.open;
  }

  // Abandons a file that is still being read. It loads again when next shown.
  function stopLoading() {
    if (status !== "loading") return;
    fileKey = null;
    loadCount += 1;
    window.GCODE?.ui?.worker?.terminate();
    setStatus("empty");
  }

  // Runs with every status message while a screen with the viewer is open.
  function update() {
    if (!ui.config.gcodeViewer || !isShown()) return;
    const file = state.job?.file;
    ui.setText(byId("gcode-name"), file?.path ? file.display || file.name : "G-code");
    if (!file?.path) {
      if (status === "empty" && fileKey === null) return;
      fileKey = null;
      loadCount += 1;
      window.GCODE?.ui?.worker?.terminate();
      if (window.GCODE?.ui?.worker) window.GCODE.ui.clear();
      setStatus("empty");
      showMessage("No file selected. Load one from the Files screen.");
      return;
    }

    const key = JSON.stringify([file.origin, file.path, file.date, file.size]);
    if (key !== fileKey) {
      fileKey = key;
      followSwitch.checked = true;
      if (isLargeFile(file.size)) {
        loadCount += 1;
        window.GCODE?.ui?.worker?.terminate();
        setStatus("waiting");
        showMessage(
          `This file is large (${ui.formatSize(file.size)}). Showing it may slow down or crash this browser.`,
          "Show anyway",
        );
      } else {
        load();
      }
      return;
    }

    const isPrinting = ui.isBusy() || state.flags.paused;
    const filePosition = state.progress?.filepos;
    if (status !== "ready" || !followSwitch.checked || !isPrinting) return;
    if (filePosition === null || filePosition === undefined) return;
    showPercentage((filePosition * 100) / file.size);
  }

  // Completes the drawing: the last status message arrives before the last line.
  function finish() {
    if (status === "ready" && followSwitch.checked) showPercentage(100);
  }

  function resetView() {
    options.centerViewport = false;
    options.zoomInOnModel = false;
    saveOptions();
    applyOptions();
    if (window.GCODE?.ui?.worker) window.GCODE.ui.resetViewport();
  }

  // ~~ Touch gestures

  // The engine only knows the mouse. Fingers are translated into the few event fields
  // it reads: one finger drags, two fingers turn the wheel.
  const wheelStep = Math.pow(1.1, 0.4);
  const fingers = new Map();
  let isDragging = false;
  let pinchDistance = 0;
  let isGestureQueued = false;

  function sendMouse(type, point, extra) {
    const bounds = canvas.getBoundingClientRect();
    const scale = canvas.width / pixelRatio / bounds.width;
    // The engine treats 0 as missing, hence the minimum.
    const offsetX = Math.max(0.01, (point.x - bounds.left) * scale);
    const offsetY = Math.max(0.01, (point.y - bounds.top) * scale);
    const event = new Event(type, { cancelable: true });
    ["offsetX", "offsetY"].forEach((name, index) =>
      Object.defineProperty(event, name, { value: [offsetX, offsetY][index] }),
    );
    canvas.dispatchEvent(Object.assign(event, extra));
  }

  function endDrag() {
    if (!isDragging) return;
    isDragging = false;
    sendMouse("mouseup", { x: 0, y: 0 });
    // The engine disables text selection for the whole page and leaves it that way.
    document.body.style.userSelect = "";
    document.body.style.webkitUserSelect = "";
  }

  function getPinch() {
    const [first, second] = [...fingers.values()];
    return {
      distance: Math.hypot(first.x - second.x, first.y - second.y),
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    };
  }

  function beginGesture() {
    endDrag();
    if (fingers.size === 1) {
      isDragging = true;
      sendMouse("mousedown", [...fingers.values()][0]);
    } else if (fingers.size === 2) {
      pinchDistance = getPinch().distance;
    }
  }

  function applyGesture() {
    isGestureQueued = false;
    if (status !== "ready") return;
    if (fingers.size === 1 && isDragging) {
      sendMouse("mousemove", [...fingers.values()][0]);
    } else if (fingers.size === 2) {
      const { distance, center } = getPinch();
      if (!(distance > 0 && pinchDistance > 0)) return;
      const steps = Math.trunc(Math.log(distance / pinchDistance) / Math.log(wheelStep));
      if (!steps) return;
      sendMouse("mousemove", center);
      for (let step = 0; step < Math.abs(steps); step += 1) {
        sendMouse("mousewheel", center, { wheelDelta: steps });
      }
      pinchDistance *= Math.pow(wheelStep, steps);
    }
  }

  function releaseFinger(event) {
    if (fingers.delete(event.pointerId)) beginGesture();
  }

  function bindGestures() {
    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" || status !== "ready") return;
      canvas.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      beginGesture();
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!fingers.has(event.pointerId)) return;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      // Large layers take a while to draw: at most one drawing per frame.
      if (isGestureQueued) return;
      isGestureQueued = true;
      requestAnimationFrame(applyGesture);
    });
    canvas.addEventListener("pointerup", releaseFinger);
    canvas.addEventListener("pointercancel", releaseFinger);
  }

  function bindControls() {
    byId("gcode-load").addEventListener("click", load);
    byId("gcode-reload").addEventListener("click", load);
    byId("gcode-reset-view").addEventListener("click", resetView);
    byId("gcode-previous").addEventListener("click", () =>
      selectLayer(Number(layerSlider.value) - 1),
    );
    byId("gcode-next").addEventListener("click", () =>
      selectLayer(Number(layerSlider.value) + 1),
    );
    layerSlider.addEventListener("input", () => selectLayer(Number(layerSlider.value)));
    commandSlider.addEventListener("input", () =>
      selectCommand(Number(commandSlider.value)),
    );
    followSwitch.addEventListener("change", () => {
      shownPosition = "";
      update();
    });
    optionInputs.forEach((input) =>
      input.addEventListener("change", () => {
        const key = input.dataset.gcodeOption;
        if (!input.checked && (key === "centerViewport" || key === "zoomInOnModel")) {
          resetView();
          return;
        }
        options[key] = input.checked;
        saveOptions();
        applyOptions();
      }),
    );
    expander.addEventListener("toggle", () => {
      if (expander.open) update();
      else if (!state.views.includes("gcode")) stopLoading();
    });
    saveOptions();
    bindGestures();
  }

  if (ui.config.gcodeViewer) bindControls();
  ui.gcode = { update, finish, showInCurrentView };
})();
