/* Navigation, live updates, and the status, control, temperature and more screens. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId, createElement } = ui;
  const maxLogLines = 300;
  // Milliseconds of terminal lines that can be copied.
  const copyWindow = 15000;
  // Milliseconds without a scroll event after which scrolling counts as finished.
  const scrollPause = 200;
  // Marlin adds these to its heating reports and OctoPrint takes them for sensors:
  // W is the remaining hold time in seconds, E the number of the heating extruder.
  const nonHeaterKeys = ["W", "E"];
  // Width in pixels that a screen needs beside others, and that the arrows need.
  const minColumnWidth = 320;
  const arrowSpace = 112;

  let isSocketConnected = false;
  let serverSignature = null;
  let connectionOptions = null;
  // The connection chosen in its card, or null while nothing was changed there. This
  // device keeps it until connecting saves it in OctoPrint.
  let connectionChoice = JSON.parse(ui.readPreference("shadcnUiConnection", "null"));
  let isConnectRequested = false;
  let editedHeater = null;
  let lastRequirements = "";
  let columns = 1;
  let screens = ["status"];
  let slideIndex = 0;
  let slideTimer = null;
  let isSliding = false;
  let scrollTimer = null;
  let isRenderPending = false;
  let isRestartExpected = false;
  let totalHeight = null;
  let totalHeightKey = null;

  OctoPrint.options.baseurl = ui.config.baseUrl;
  OctoPrint.options.apiVersion = "2.0.0";

  // ~~ Navigation

  // Lists the screens that have something to show to this user.
  function getScreenNames() {
    const isPermitted = (element) => !element.classList.contains("is-forbidden");
    return [...document.querySelectorAll("[data-view]")]
      .filter((view) => {
        const fixedParts = [...view.children].filter((part) => !part.dataset.block);
        const hasContent =
          fixedParts.some(isPermitted) || ui.layout.hasCards(view.dataset.view);
        return isPermitted(view) && hasContent;
      })
      .map((view) => view.dataset.view);
  }

  const isSmallScreen = () => Math.min(screen.width, screen.height) < 600;

  // Screens side by side, or 1 for the phone layout. Phones held sideways are wide but
  // too low for it.
  function countColumns() {
    if (!matchMedia("(min-height: 600px)").matches) return 1;
    const choice = ui.readPreference("shadcnUiColumns", "auto");
    let count = 1;
    if (choice !== "auto") {
      const fitting = Math.floor((window.innerWidth - arrowSpace) / minColumnWidth);
      count = Math.min(Number(choice) || 1, fitting);
    } else if (matchMedia("(min-width: 900px)").matches) {
      count = matchMedia("(min-width: 1280px)").matches ? 3 : 2;
    }
    return Math.max(1, Math.min(count, getScreenNames().length));
  }

  // Shows the screen named in the address. Side by side, it becomes the leftmost one, as
  // far as enough screens follow it.
  function showView(requested = window.location.hash.slice(1)) {
    const names = getScreenNames();
    const name = names.includes(requested) ? requested : names[0];
    const wasWide = columns > 1;
    columns = countColumns();
    const isWide = columns > 1;

    screens = isWide ? names : [name];

    document.querySelectorAll("[data-view]").forEach((view) => {
      view.hidden = !screens.includes(view.dataset.view);
    });
    document.body.classList.toggle("is-wide", isWide);
    byId("app").style.setProperty("--columns", columns);
    if (isWide) {
      slideTo(screens.indexOf(name), wasWide && state.views.length > 0);
    } else if (wasWide || state.views[0] !== name) {
      byId("app").scrollTop = 0;
    }
    showScreens(isWide ? slideIndex : 0, true);
  }

  // Marks the screens from the given position on as in sight, and wakes them up.
  function showScreens(index, isForced) {
    const views = screens.slice(index, index + columns);
    const names = getScreenNames();
    byId("bottom-nav")
      .querySelectorAll("a")
      .forEach((link) => {
        const name = link.hash.slice(1);
        ui.setHidden(link, !names.includes(name));
        if (views.includes(name)) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
    byId("slide-left").hidden = columns === 1 || index <= 0;
    byId("slide-right").hidden = columns === 1 || index + columns >= screens.length;

    changeSight(() => {
      state.views = views;
    }, isForced);
  }

  // Runs a function that brings other places into sight, moves the cards there and wakes up
  // those that were out of sight before, or all of them.
  function changeSight(change, isForced) {
    const loaders = {
      files: ui.files.show,
      history: ui.history.show,
      power: ui.power.load,
      connection: loadConnection,
      "z-offset": ui.settings.show,
      feed: ui.feed.show,
      system: loadSystemCommands,
    };
    const shown = isForced ? [] : Object.keys(loaders).filter(ui.isInSight);
    change();
    ui.layout.arrange();
    ui.webcam.showInCurrentView();
    ui.gcode.showInCurrentView();
    const names = Object.keys(loaders).filter(
      (name) => ui.isInSight(name) && !shown.includes(name),
    );
    new Set(names.map((name) => loaders[name])).forEach((load) => load());
    render();
  }

  // Opens the settings. Cards that are also on a screen move over until they are closed,
  // so the screens are put back to the same position then.
  function openSettings() {
    const drawer = byId("settings-drawer");
    const areas = [byId("app"), ...document.querySelectorAll("[data-view]")];
    const positions = areas.map((area) => area.scrollTop);
    changeSight(() => drawer.showModal());
    drawer.addEventListener(
      "close",
      () => {
        changeSight(() => {});
        areas.forEach((area, index) => {
          area.scrollTop = positions[index];
        });
      },
      { once: true },
    );
  }

  // Follows a link to a card, wherever the layout has put it.
  function goToBlock(event) {
    event.preventDefault();
    const name = event.currentTarget.dataset.goto;
    const drawer = byId("settings-drawer");
    const screenName = ui.layout.findScreen(name);
    if (!screenName) {
      if (!drawer.open) openSettings();
      ui.getBlock(name).scrollIntoView({ block: "start" });
    } else if (drawer.open) {
      drawer.addEventListener("close", () => goToScreen(screenName, name), {
        once: true,
      });
      drawer.close();
    } else {
      goToScreen(screenName, name);
    }
  }

  // Shows a screen, scrolled to one of its cards.
  function goToScreen(screenName, name) {
    window.history.pushState(null, "", `#${screenName}`);
    showView(screenName);
    const block = ui.getBlock(name);
    const area = columns > 1 ? block.closest("[data-view]") : byId("app");
    const distance = block.getBoundingClientRect().top - area.getBoundingClientRect().top;
    // The screens have a margin of 16 pixels.
    area.scrollTop += distance - 16;
  }

  // ~~ Screens side by side

  function getColumnWidth() {
    return byId("app").clientWidth / columns || 1;
  }

  function slideTo(index, isSmooth) {
    slideIndex = Math.max(0, Math.min(index, screens.length - columns));
    const isAnimated =
      isSmooth && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const left = slideIndex * getColumnWidth();
    isSliding = isAnimated && Math.abs(byId("app").scrollLeft - left) > 1;
    byId("app").scrollTo({ left, behavior: isAnimated ? "smooth" : "instant" });
  }

  function slideBy(step) {
    slideTo(slideIndex + step, true);
    settle();
  }

  // Shows the screens at the current position and keeps the address in step, so that
  // reloading the page or narrowing the window returns to the leftmost one.
  function settle() {
    window.history.replaceState(null, "", `#${screens[slideIndex]}`);
    showScreens(slideIndex, false);
  }

  // Follows scrolling by hand. A slide started by a button has announced its goal.
  function handleSlide() {
    if (columns === 1) return;
    clearTimeout(slideTimer);
    slideTimer = setTimeout(() => {
      const distance = byId("app").scrollLeft - slideIndex * getColumnWidth();
      // Moving the video or a busy browser can stop a slide halfway: continue it.
      if (isSliding && Math.abs(distance) > 1) {
        slideTo(slideIndex, true);
        return;
      }
      isSliding = false;
      followSlide();
    }, 150);
    if (!isSliding) followSlide();
  }

  function followSlide() {
    const index = Math.round(byId("app").scrollLeft / getColumnWidth());
    if (columns === 1 || index === slideIndex) return;
    slideIndex = index;
    settle();
  }

  // Marks phones for the style sheet, which shows them the page upright only. The screen
  // decides, because an on-screen keyboard also makes the window low and wide.
  function markPhone() {
    const isPhone = isSmallScreen() && matchMedia("(pointer: coarse)").matches;
    document.body.classList.toggle("is-phone", isPhone);
  }

  function handleResize() {
    markPhone();
    if (countColumns() !== columns) showView();
    else if (columns > 1) slideTo(slideIndex, false);
  }

  // ~~ Status

  function renderHeader() {
    const badge = byId("state-badge");
    ui.setText(
      byId("state-text"),
      isSocketConnected ? state.stateText || "Unknown" : "Offline",
    );
    const hasProgress = isSocketConnected && hasActiveJob();
    ui.setHidden(byId("state-percent"), !hasProgress);
    if (hasProgress) ui.setText(byId("state-percent"), getJobSummary().percentText);
    let variant = "secondary";
    if (state.flags.error || !isSocketConnected) variant = "destructive";
    else if (ui.isBusy()) variant = "primary";
    if (badge.dataset.variant !== variant) badge.dataset.variant = variant;
  }

  function hasActiveJob() {
    return ui.isBusy() || Boolean(state.flags.paused);
  }

  // Fetches the model height from OctoPrint's file analysis, once per file.
  async function loadTotalHeight() {
    const file = state.job?.file;
    const key = file?.path
      ? JSON.stringify([file.origin, file.path, file.date, file.size])
      : null;
    if (key === totalHeightKey) return;
    totalHeightKey = key;
    totalHeight = null;
    if (!key) return;
    let height = null;
    try {
      const details = await OctoPrint.files.get(file.origin, file.path);
      height = details?.gcodeAnalysis?.printingArea?.maxZ;
    } catch (error) {
      // Without the analysis only the current height is shown.
    }
    // Another file may have been selected in the meantime.
    if (key !== totalHeightKey) return;
    totalHeight = Number.isFinite(height) && height > 0 ? height : null;
    render();
  }

  // Formats the last commanded Z position, followed by the model height if known.
  function formatHeight() {
    const trim = (value) => String(Number(value.toFixed(2)));
    const current = Number.isFinite(state.currentZ) ? trim(state.currentZ) : "–";
    if (totalHeight !== null) return `${current} / ${trim(totalHeight)} mm`;
    return current === "–" ? current : `${current} mm`;
  }

  // Formats how much of the file OctoPrint has sent to the printer, followed by its size.
  function formatFileProgress() {
    const size = state.job?.file?.size;
    if (!size) return "–";
    return `${ui.formatSize(state.progress?.filepos ?? 0)} / ${ui.formatSize(size)}`;
  }

  // Collects the texts shared by the status card and the full-screen video.
  function getJobSummary() {
    const { job, progress, flags } = state;
    const percent = progress?.completion || 0;
    const remaining = progress?.printTimeLeft;
    return {
      name: job?.file?.display || job?.file?.name || "",
      percent,
      percentText: `${percent.toFixed(percent < 10 ? 1 : 0)}%`,
      elapsed: ui.formatDuration(progress?.printTime),
      remaining: ui.formatDuration(remaining),
      finish: remaining && !flags.paused ? `Done ${formatFinish(remaining)}` : "",
      height: formatHeight(),
    };
  }

  // Fills the panel over the full-screen video. CSS hides it outside full screen.
  function renderVideoSummary() {
    const hasJob = hasActiveJob();
    ui.setHidden(byId("webcam-job"), !hasJob);
    if (!hasJob) return;
    const summary = getJobSummary();
    ui.setText(byId("webcam-job-name"), summary.name);
    ui.setText(byId("webcam-job-percent"), summary.percentText);
    ui.setProgressBar("webcam-job-bar", summary.percent);
    let notice = "";
    // The header and the connection alert are hidden in full screen.
    if (!isSocketConnected) notice = "Offline";
    else if (state.flags.paused) notice = state.stateText;
    const facts = [
      notice,
      `Elapsed ${summary.elapsed}`,
      `Remaining ${summary.remaining}`,
      summary.finish,
      `Height ${summary.height}`,
      ...getHeaters().map((heater) => `${heater.label} ${formatReading(heater)}`),
    ];
    ui.updateChildren(
      byId("webcam-job-facts"),
      facts.filter(Boolean).map((fact) => createElement("span", {}, fact)),
    );
  }

  function renderStatus() {
    const { flags } = state;
    const file = state.job?.file;
    const hasFile = Boolean(file?.name);
    const hasJob = hasActiveJob();
    const isSettling =
      flags.pausing || flags.resuming || flags.cancelling || flags.finishing;

    ui.setText(
      byId("job-name"),
      hasFile ? file.display || file.name : "No file selected",
    );
    let text = "";
    if (state.stateError) text = state.stateError;
    else if (flags.closedOrError) text = "The printer is not connected.";
    else if (!hasJob && hasFile) text = "Ready to print";
    ui.setText(byId("job-message"), text);

    ui.setHidden(byId("job-progress"), !hasJob);
    if (hasJob) {
      const summary = getJobSummary();
      ui.setText(byId("job-percent"), summary.percentText);
      ui.setProgressBar("job-bar", summary.percent);
      ui.setText(byId("job-elapsed"), summary.elapsed);
      ui.setText(byId("job-remaining"), summary.remaining);
      ui.setText(byId("job-height"), summary.height);
      ui.setText(byId("job-file-progress"), formatFileProgress());
      ui.setText(byId("job-eta"), summary.finish);
    }

    ui.setHidden(byId("job-start"), !(flags.ready && hasFile));
    ui.setHidden(byId("job-pause"), !hasJob || flags.paused);
    byId("job-pause").disabled = Boolean(isSettling);
    ui.setHidden(byId("job-resume"), !flags.paused);
    ui.setHidden(byId("job-cancel"), !hasJob);
    byId("job-cancel").disabled = Boolean(flags.cancelling || flags.finishing);
    ui.setHidden(byId("job-choose"), !flags.ready);
    ui.setHidden(byId("job-connect"), !flags.closedOrError);

    const heaters = getHeaters();
    const summary = byId("temperature-summary");
    ui.setHidden(summary, !heaters.length);
    ui.updateChildren(
      summary,
      heaters.map((heater) =>
        createElement(
          "div",
          {},
          createElement("span", { class: "muted" }, heater.label),
          createElement("strong", {}, formatReading(heater)),
        ),
      ),
    );
  }

  function formatFinish(seconds) {
    const finish = new Date(Date.now() + seconds * 1000);
    const time = finish.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (finish.toDateString() === new Date().toDateString()) return time;
    return `${finish.toLocaleDateString([], { weekday: "short" })} ${time}`;
  }

  async function cancelPrint() {
    const isConfirmed = await ui.confirmAction({
      title: "Cancel this print?",
      text: "The print stops now and cannot be continued.",
      action: "Cancel print",
      destructive: true,
    });
    if (isConfirmed) ui.run(OctoPrint.job.cancel(), "Could not cancel the print");
  }

  // ~~ Temperatures

  function getLabel(key, toolCount) {
    if (key === "bed") return "Bed";
    if (key === "chamber") return "Chamber";
    const tool = /^tool(\d+)$/.exec(key);
    if (!tool) return key;
    return toolCount > 1 ? `Tool ${tool[1]}` : "Hotend";
  }

  // Lists heaters the printer currently reports, tools first.
  function getHeaters() {
    const latest = state.temperatures[state.temperatures.length - 1];
    if (!latest || !state.flags.operational) return [];
    const keys = Object.keys(latest).filter((key) => {
      if (key === "time" || typeof latest[key]?.actual !== "number") return false;
      if (nonHeaterKeys.includes(key)) return false;
      if (key === "bed" && state.profile?.heatedBed === false) return false;
      return !(key === "chamber" && state.profile?.heatedChamber === false);
    });
    const rank = (key) => {
      if (key.startsWith("tool")) return 0;
      return key === "bed" ? 1 : 2;
    };
    keys.sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }),
    );
    const toolCount = keys.filter((key) => /^tool\d+$/.test(key)).length;
    return keys.map((key) => ({
      key,
      label: getLabel(key, toolCount),
      color: `var(--series-${key}, var(--series-other))`,
      actual: latest[key].actual,
      target: latest[key].target,
      isSettable: /^(tool\d+|bed|chamber)$/.test(key),
    }));
  }

  function formatReading({ actual, target }) {
    return `${actual.toFixed(0)}°${target ? ` / ${target.toFixed(0)}°` : ""}`;
  }

  function renderTemperatures() {
    const heaters = getHeaters();
    const canControl = ui.hasPermission("CONTROL");
    const list = byId("heater-list");
    ui.setHidden(byId("heater-empty"), heaters.length > 0);
    ui.setHidden(byId("heater-hint"), !heaters.some(({ isSettable }) => isSettable));

    // Rows are reused: replacing them twice a second would swallow taps.
    const signature = heaters.map(({ key, label }) => `${key}:${label}`).join();
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature;
      list.replaceChildren(
        ...heaters.map((heater) => {
          const mark = createElement("i", { class: "series-key" });
          mark.style.background = heater.color;
          const button = createElement(
            "button",
            { type: "button" },
            mark,
            createElement("span", {}, heater.label),
            createElement("strong", {}),
            createElement("span", { class: "muted" }),
          );
          button.addEventListener("click", () => openHeater(heater.key));
          return createElement("li", {}, button);
        }),
      );
    }
    heaters.forEach((heater, index) => {
      const button = list.children[index].firstElementChild;
      button.disabled = !canControl || !heater.isSettable;
      ui.setText(button.querySelector("strong"), `${heater.actual.toFixed(1)}°`);
      ui.setText(
        button.querySelector(".muted"),
        heater.target ? `→ ${heater.target.toFixed(0)}°` : "Off",
      );
    });

    byId("chart-card").hidden =
      !heaters.length || state.settings?.feature?.temperatureGraph === false;
    if (!byId("chart-card").hidden && ui.isInSight("chart")) {
      ui.chart.update(state.temperatures, heaters, getHistoryMinutes());
    }
    ui.setHidden(byId("preset-card"), !heaters.length);
  }

  function getHistoryMinutes() {
    return state.settings?.temperature?.cutoff || 30;
  }

  function addTemperatures(points) {
    if (!points?.length) return;
    state.temperatures.push(...points);
    const newest = state.temperatures[state.temperatures.length - 1].time;
    const oldest = newest - getHistoryMinutes() * 60;
    state.temperatures = state.temperatures.filter((point) => point.time >= oldest);
  }

  // Reads a preset's value for a heater, or null when the preset skips it.
  function getPresetTarget(preset, key) {
    const value = key.startsWith("tool") ? preset.extruder : preset[key];
    if (value === null || value === undefined || value === "") return null;
    return Number.isFinite(Number(value)) ? Number(value) : null;
  }

  function setTarget(key, target) {
    if (key === "bed") return OctoPrint.printer.setBedTargetTemperature(target);
    if (key === "chamber") return OctoPrint.printer.setChamberTargetTemperature(target);
    return OctoPrint.printer.setToolTargetTemperatures({ [key]: target });
  }

  // Asks before heaters change in a way that can ruin a running or paused print. Takes the
  // heaters with their new targets, and resolves to whether to go on.
  async function confirmTargets(title, action, changes) {
    const changed = changes.filter(({ heater, target }) => target !== heater.target);
    if (!hasActiveJob() || !changed.length) return true;
    const list = changed
      .map(({ heater, target }) => `${heater.label} ${heater.target || 0}° to ${target}°`)
      .join(", ");
    return ui.confirmAction({
      title,
      text: `${list}. This can ruin the print.`,
      action,
      destructive: true,
    });
  }

  async function applyPreset(preset) {
    const changes = getHeaters()
      .filter((heater) => heater.isSettable)
      .map((heater) => ({ heater, target: getPresetTarget(preset, heater.key) }))
      .filter(({ target }) => target !== null);
    const title = `Apply "${preset.name}" during the print?`;
    if (!(await confirmTargets(title, "Apply", changes))) return;
    await ui.run(
      Promise.all(changes.map(({ heater, target }) => setTarget(heater.key, target))),
      "Could not set every heater",
      `${preset.name} applied`,
    );
  }

  function renderPresets() {
    const presets = state.settings?.temperature?.profiles || [];
    const off = { name: "All off", extruder: 0, bed: 0, chamber: 0 };
    byId("preset-list").replaceChildren(
      ...[...presets, off].map((preset) => {
        const button = createElement(
          "button",
          { type: "button", class: "btn", "data-variant": "outline" },
          preset.name,
        );
        button.addEventListener("click", () => applyPreset(preset));
        return button;
      }),
    );
  }

  function openHeater(key) {
    const heater = getHeaters().find((item) => item.key === key);
    if (!heater) return;
    editedHeater = key;
    byId("heater-title").textContent = heater.label;
    byId("heater-current").textContent = `Now ${heater.actual.toFixed(1)} °C`;
    byId("heater-target").value = heater.target || "";
    const presets = (state.settings?.temperature?.profiles || [])
      .map((preset) => ({ name: preset.name, target: getPresetTarget(preset, key) }))
      .filter(({ target }) => target);
    byId("heater-presets").replaceChildren(
      ...presets.map(({ name, target }) => {
        const button = createElement(
          "button",
          { type: "button", class: "btn", "data-variant": "outline" },
          `${name} ${target}°`,
        );
        button.addEventListener("click", () => {
          byId("heater-target").value = target;
        });
        return button;
      }),
    );
    byId("heater-drawer").showModal();
  }

  // Small adjustments are normal during a print, so only turning a heater off asks.
  async function submitTarget(target) {
    const key = editedHeater;
    byId("heater-drawer").close();
    const heater = getHeaters().find((item) => item.key === key);
    if (target === 0 && heater) {
      const title = `Turn off ${heater.label.toLowerCase()} during the print?`;
      if (!(await confirmTargets(title, "Turn off", [{ heater, target }]))) return;
    }
    ui.run(setTarget(key, target), "Could not set the temperature");
  }

  // ~~ Control

  function renderControl() {
    let text = "";
    if (!state.flags.operational) text = "Connect the printer to use the controls.";
    ui.setText(byId("control-notice"), text);
    ui.setHidden(byId("control-notice"), !text);

    const tools = getHeaters().filter(({ key }) => /^tool\d+$/.test(key));
    const count = Math.max(tools.length, state.profile?.extruder?.count || 1);
    const picker = byId("extrude-tool");
    ui.setHidden(byId("extrude-tool-field"), count < 2);
    if (picker.options.length !== count) {
      picker.replaceChildren(
        ...Array.from({ length: count }, (unused, index) =>
          createElement("option", { value: `tool${index}` }, `Tool ${index}`),
        ),
      );
    }
  }

  function jog(axis, direction) {
    const distance = Number(document.querySelector("[name=jog-distance]:checked").value);
    const isInverted = state.profile?.axes?.[axis]?.inverted;
    const amount = distance * direction * (isInverted ? -1 : 1);
    ui.run(OctoPrint.printer.jog({ [axis]: amount }), "Could not move the axis");
  }

  async function extrude(direction) {
    const length = Number(byId("extrude-length").value);
    if (!(length > 0)) {
      ui.toast("error", "Enter a length above 0 mm");
      return;
    }
    if (!byId("extrude-tool-field").hidden) {
      const tool = byId("extrude-tool").value;
      const isSelected = await ui.run(
        OctoPrint.printer.selectTool(tool),
        "Could not select the tool",
      );
      if (!isSelected) return;
    }
    ui.run(OctoPrint.printer.extrude(length * direction), "Could not move the filament");
  }

  function setFan(percent) {
    const speed = Math.round((percent / 100) * 255);
    ui.run(OctoPrint.control.sendGcode(`M106 S${speed}`), "Could not set the fan");
  }

  // ~~ Connection, system and session

  function createSelectField(id, label, options) {
    const select = createElement("select", { id });
    options.forEach(({ text }, index) =>
      select.append(createElement("option", { value: index }, text)),
    );
    return createElement(
      "div",
      { class: "field" },
      createElement("label", { for: id }, label),
      select,
    );
  }

  function getPreferredParameters(connector) {
    const preferred =
      connectionChoice?.connector === connector
        ? connectionChoice
        : connectionOptions.preferredConnector;
    return preferred?.connector === connector ? preferred.parameters || {} : {};
  }

  // Offers a list for every parameter with fixed choices. Anything else a connector
  // needs is taken from the connection saved in the standard interface.
  function renderConnectionParameters() {
    const name = byId("connection-connector").value;
    const connector = connectionOptions.connectors.find(
      (item) => item.connector === name,
    );
    const preferred = getPreferredParameters(name);
    const fields = Object.entries(connector?.parameters || {})
      .filter(
        ([, choices]) =>
          Array.isArray(choices) && choices.every((choice) => Object(choice) !== choice),
      )
      .map(([key, choices]) => {
        const options = [
          { text: "Auto", value: undefined },
          ...choices.map((choice) => ({ text: String(choice), value: choice })),
        ];
        // The port of a printer that is switched off is not listed, but still the choice.
        const wanted = preferred[key];
        const isMissing =
          Boolean(wanted) && wanted !== "AUTO" && !choices.includes(wanted);
        if (isMissing) options.push({ text: `${wanted} (not found)`, value: wanted });
        const label = key.charAt(0).toUpperCase() + key.slice(1);
        const field = createSelectField(`connection-parameter-${key}`, label, options);
        const select = field.querySelector("select");
        select.dataset.parameter = key;
        const index = options.findIndex(
          ({ value }) => value !== undefined && value === wanted,
        );
        select.value = Math.max(0, index);
        if (isMissing) select.dataset.missing = index;
        select.connectionValues = options.map(({ value }) => value);
        return field;
      });
    byId("connection-parameters").replaceChildren(...fields);
    renderConnection();
  }

  function renderConnection() {
    const isClosed = Boolean(state.flags.closedOrError);
    ui.setText(byId("connection-state"), state.stateText);
    ui.setHidden(byId("connection-connect"), !isClosed);
    ui.setHidden(byId("connection-disconnect"), isClosed);
    // The choices matter for the next connection, as far as there are any.
    const hasChoices = [...byId("connection-settings").children].some(
      (element) => !element.hidden && element.querySelector("select"),
    );
    ui.setHidden(byId("connection-settings"), !isClosed || !hasChoices);
  }

  // Fills the lists of the connection card. Resolves to whether that worked.
  async function loadConnection() {
    if (!ui.hasPermission("CONNECTION")) return false;
    try {
      connectionOptions = (await OctoPrint.connection.getSettings()).options;
    } catch (error) {
      ui.run(Promise.reject(error), "Could not load the connection settings");
      return false;
    }
    const { connectors, profiles, preferredConnector, preferredProfile } =
      connectionOptions;
    const connectorPicker = byId("connection-connector");
    connectorPicker.replaceChildren(
      ...connectors.map((item) =>
        createElement("option", { value: item.connector }, item.name),
      ),
    );
    const connector = (connectionChoice || preferredConnector)?.connector;
    if (connectors.some((item) => item.connector === connector)) {
      connectorPicker.value = connector;
    }
    connectorPicker.parentElement.hidden = connectors.length < 2;

    const profilePicker = byId("connection-profile");
    profilePicker.replaceChildren(
      ...profiles.map((item) => createElement("option", { value: item.id }, item.name)),
    );
    const profile = connectionChoice?.printerProfile || preferredProfile;
    if (profiles.some((item) => item.id === profile)) profilePicker.value = profile;
    profilePicker.parentElement.hidden = profiles.length < 2;
    renderConnectionParameters();
    return true;
  }

  // Collects the connection as it is set in the card.
  function readConnection() {
    const connector = byId("connection-connector").value;
    const parameters = { ...getPreferredParameters(connector) };
    byId("connection-parameters")
      .querySelectorAll("[data-parameter]")
      .forEach((select) => {
        const value = select.connectionValues[select.value];
        if (value === undefined) delete parameters[select.dataset.parameter];
        else parameters[select.dataset.parameter] = value;
      });
    return { connector, parameters, printerProfile: byId("connection-profile").value };
  }

  function setConnectionChoice(choice) {
    connectionChoice = choice;
    ui.writePreference("shadcnUiConnection", JSON.stringify(choice));
  }

  function changeConnection(event) {
    if (event.target === byId("connection-connector")) renderConnectionParameters();
    setConnectionChoice(readConnection());
  }

  // Connects as set in the connection card. OctoPrint remembers a changed one.
  async function connectPrinter() {
    if (isConnectRequested) return;
    isConnectRequested = true;
    // A printer that was just switched on may have brought a new port.
    if (await loadConnection()) await requestConnection();
    isConnectRequested = false;
  }

  async function requestConnection() {
    const missing = [
      ...byId("connection-parameters").querySelectorAll("[data-missing]"),
    ].find((select) => select.value === select.dataset.missing);
    if (missing) {
      const value = missing.connectionValues[missing.value];
      ui.toast(
        "error",
        "Could not connect",
        `${value} was not found. Check that the printer is on, or change the choice under Printer connection.`,
      );
      return;
    }
    const connection = readConnection();
    if (connectionChoice) connection.save = true;
    const isSent = await ui.run(
      OctoPrint.connection.connect(connection),
      "Could not connect",
    );
    if (!isSent || !connectionChoice) return;
    setConnectionChoice(null);
    loadConnection();
  }

  async function disconnectPrinter() {
    if (ui.isBusy() || state.flags.paused) {
      const isConfirmed = await ui.confirmAction({
        title: "Disconnect during a print?",
        text: "Disconnecting now may ruin the print.",
        action: "Disconnect",
        destructive: true,
      });
      if (!isConfirmed) return;
    }
    ui.run(OctoPrint.connection.disconnect(), "Could not disconnect");
  }

  // OctoPrint's confirmation texts contain markup; only their text is shown.
  function stripMarkup(html) {
    return new DOMParser().parseFromString(html || "", "text/html").body.textContent;
  }

  async function runSystemCommand(command) {
    const isConfirmed = await ui.confirmAction({
      title: `${command.name}?`,
      text: stripMarkup(command.confirm),
      action: "Continue",
      destructive: true,
    });
    if (!isConfirmed) return;

    const execute = () => OctoPrint.system.executeCommand(command.source, command.action);
    const failure = `Could not run "${command.name}"`;
    const isSent = command.fresh_credentials
      ? await ui.runWithFreshLogin(execute, failure)
      : await ui.run(execute(), failure);
    if (!isSent) return;
    if (byId("system-drawer").open) byId("system-drawer").close();
    ui.toast("success", "Command sent");
    if (command.source === "core") isRestartExpected = true;
  }

  async function loadSystemCommands() {
    if (!ui.hasPermission("SYSTEM")) return;
    let sources;
    try {
      sources = await OctoPrint.system.getCommands();
    } catch (error) {
      return;
    }
    const commands = [...sources.core, ...sources.plugin, ...sources.custom].filter(
      (command) => command.name && command.action !== "divider",
    );
    const restart = commands.find(
      ({ source, action }) => source === "core" && action === "restart",
    );
    const runRestart = restart ? () => runSystemCommand(restart) : null;
    ui.plugins.setRestart(runRestart);
    ui.updates.setRestart(runRestart);
    byId("system-open").hidden = !commands.length;
    byId("system-list").replaceChildren(
      ...commands.map((command) => {
        const button = createElement(
          "button",
          { type: "button", class: "btn", "data-variant": "outline" },
          command.name,
        );
        button.addEventListener("click", () => runSystemCommand(command));
        return button;
      }),
    );
  }

  function renderSession() {
    const name = state.user?.name;
    byId("session-user").textContent = name ? `Logged in as ${name}` : "Not logged in";
    byId("session-login").hidden = Boolean(name);
    byId("session-logout").hidden = !name;
  }

  function reloadPage() {
    window.location.replace(ui.config.baseUrl);
  }

  async function logOut() {
    if (await ui.run(OctoPrint.browser.logout(), "Could not log out")) reloadPage();
  }

  function applyTheme(theme) {
    const isDark =
      theme === "dark" ||
      (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", isDark);
    document.querySelector("meta[name=theme-color]").content = isDark
      ? "#0a0a0a"
      : "#ffffff";
  }

  // ~~ Terminal

  // Plain confirmations of the printer, such as "ok" or "ok N12 P15 B3". One with a value,
  // such as "ok T:210.0", does not count.
  const confirmation = /^(?:Recv:|<<<)\s*ok(?:\s+[NPB]\d+)*\s*$/i;
  // Everything that goes to the printer, also the commands of a print.
  const sentLine = /^(?:Send:|>>>)/;
  // The lines at the moment of pausing, or null while the terminal is live.
  let pausedLogs = null;
  // The lines to copy with the time of their arrival, oldest first. Not limited by
  // maxLogLines, because a print can exceed that within the time. Pausing holds a copy.
  let recentLogs = [];
  let pausedRecentLogs = null;

  function dropOldLogs() {
    const start = Date.now() - copyWindow;
    recentLogs = recentLogs.filter(({ time }) => time >= start);
  }

  // Holds the terminal still, or returns it to the latest line. New lines are still collected.
  function setTerminalPaused(isPaused) {
    byId("terminal-pause").checked = isPaused;
    dropOldLogs();
    pausedLogs = isPaused ? state.logs : null;
    pausedRecentLogs = isPaused ? recentLogs : null;
    renderTerminal();
    if (!isPaused) byId("terminal-output").scrollTop = 0;
  }

  function getTerminalFilters() {
    const filters = [];
    if (byId("terminal-hide-ok").checked) filters.push(confirmation);
    if (byId("terminal-hide-sent").checked) filters.push(sentLine);
    if (!byId("terminal-filter").checked) return filters;
    const routine = (state.settings?.terminalFilters || []).flatMap(({ regex }) => {
      try {
        return [new RegExp(regex)];
      } catch (error) {
        return [];
      }
    });
    return [...filters, ...routine];
  }

  // Leaves out the lines that the switches hide.
  function filterLogs(lines) {
    const filters = getTerminalFilters();
    return lines.filter((line) => !filters.some((regex) => regex.test(line)));
  }

  // Copies the latest lines, oldest first and without the hidden ones. While paused, these
  // are the lines before the pause.
  function copyTerminal() {
    dropOldLogs();
    const lines = filterLogs((pausedRecentLogs || recentLogs).map(({ line }) => line));
    if (!lines.length) {
      ui.toast("info", "Nothing to copy", "No lines in the last 15 seconds.");
      return;
    }
    if (ui.copyText(lines.join("\n"), byId("terminal-drawer"))) {
      ui.toast("success", "Copied", `Lines: ${lines.length}`);
    } else {
      ui.toast("error", "Could not copy", "The browser did not allow it.");
    }
  }

  // Shows the newest line first. Keeps the reading position when the user has scrolled down.
  function renderTerminal() {
    const output = byId("terminal-output");
    const text = filterLogs(pausedLogs || state.logs)
      .reverse()
      .join("\n");
    if (output.textContent === text) return;
    const { scrollTop, scrollHeight } = output;
    output.textContent = text;
    output.scrollTop =
      scrollTop < 40 ? 0 : scrollTop + output.scrollHeight - scrollHeight;
  }

  // Opens the terminal at its latest line.
  function openTerminal() {
    byId("terminal-drawer").showModal();
    setTerminalPaused(false);
  }

  // Uppercases G-code like the standard terminal, honouring its exception list.
  function normalizeCommand(command) {
    const match = /^(([gmt][0-9]+)(\.[0-9]+)?)(\s.*)?$/i.exec(command);
    if (!match) return command;
    const code = match[1].toUpperCase();
    const parameters = match[4] || "";
    const keepsCase = (state.settings?.feature?.autoUppercaseBlocklist || []).some(
      (item) => item === code || item === match[2].toUpperCase(),
    );
    return code + (keepsCase ? parameters : parameters.toUpperCase());
  }

  async function sendCommand(event) {
    event.preventDefault();
    const input = byId("terminal-command");
    const command = input.value.trim();
    if (!command || !state.flags.operational) return;
    // The answer would not show while paused.
    if (pausedLogs) setTerminalPaused(false);
    const isSent = await ui.run(
      OctoPrint.control.sendGcode(normalizeCommand(command)),
      "Could not send the command",
    );
    if (isSent) input.value = "";
  }

  // ~~ Live data

  // Draws the shared chrome and only the cards in sight.
  function render() {
    isRenderPending = false;
    renderHeader();
    const requirements = JSON.stringify(state.flags);
    if (requirements !== lastRequirements) {
      lastRequirements = requirements;
      ui.applyRequirements();
      ui.files.updateFileActions();
    }
    if (hasActiveJob()) loadTotalHeight();
    if (["job", "temperatures"].some(ui.isInSight)) renderStatus();
    if (["move", "extruder"].some(ui.isInSight)) renderControl();
    if (["heaters", "chart", "presets"].some(ui.isInSight)) renderTemperatures();
    if (ui.isInSight("connection")) renderConnection();
    if (byId("terminal-drawer").open) renderTerminal();
    renderVideoSummary();
    ui.gcode.update();
    ui.plugins.update();
    ui.settings.update();
    ui.feed.update();
    ui.power.update();
    ui.updates.update();
  }

  // Holds live values back while anything scrolls, also after a flick has left the finger.
  // Safari can jump to another position when the page changes in the middle of that.
  function handleScroll() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      if (isRenderPending && !document.hidden) render();
    }, scrollPause);
  }

  // Draws new live values now, or once scrolling has stopped.
  function renderLiveData() {
    if (scrollTimer === null) render();
    else isRenderPending = true;
  }

  function handleData(data) {
    state.flags = data.state?.flags || {};
    state.stateText = data.state?.text || "";
    state.stateError = data.state?.error || "";
    state.job = data.job;
    state.progress = data.progress;
    state.currentZ = data.currentZ;
    addTemperatures(data.temps);
    if (data.logs?.length) {
      state.logs = [...state.logs, ...data.logs].slice(-maxLogLines);
      ui.settings.handleLogs(data.logs);
      ui.feed.handleLogs(data.logs);
    }
    if (!document.hidden) renderLiveData();
  }

  function handleCurrent(data) {
    const time = Date.now();
    const added = (data.logs || []).map((line) => ({ time, line }));
    recentLogs = [...recentLogs, ...added];
    dropOldLogs();
    handleData(data);
  }

  // The age of the lines in the history is unknown, so they cannot be copied by time.
  function handleHistory(data) {
    state.temperatures = [];
    state.logs = [];
    handleData(data);
  }

  function handleEvent({ type, payload }) {
    const name = payload?.name || "";
    if (type === "UpdatedFiles" || type === "MetadataAnalysisFinished") {
      ui.files.invalidate();
      // The analysis of the printing file may have finished only now.
      if (type === "MetadataAnalysisFinished") totalHeightKey = null;
    } else if (type === "SettingsUpdated") {
      loadSettings();
    } else if (type === "Connected" || type === "PrinterProfileModified") {
      loadProfile();
    } else if (type === "PrintDone") {
      ui.gcode.finish();
      ui.toast("success", "Print finished", name);
    } else if (type === "PrintFailed" && payload?.reason !== "cancelled") {
      ui.toast("error", "Print failed", name);
    }
  }

  async function loadSettings() {
    try {
      state.settings = await OctoPrint.settings.get();
    } catch (error) {
      ui.run(Promise.reject(error), "Could not load the settings");
      return;
    }
    const name = state.settings.appearance?.name || "OctoPrint";
    byId("printer-name").textContent = name;
    document.title = name;
    renderPresets();
    ui.webcam.configure(state.settings.webcam);
    render();
  }

  // The profile holds inverted axes and heater availability.
  async function loadProfile() {
    if (!ui.hasPermission("CONNECTION")) return;
    try {
      const { profiles } = await OctoPrint.printerprofiles.list();
      state.profile = Object.values(profiles).find((profile) => profile.current) || null;
    } catch (error) {
      state.profile = null;
    }
    render();
  }

  // Resolves the session's user and links it to the push socket.
  async function identifyUser() {
    state.user = await OctoPrint.browser.passiveLogin();
    // A request made before the login may have been refused.
    totalHeightKey = null;
    if (state.user.name && state.user.session) {
      OctoPrint.socket.sendAuth(state.user.name, state.user.session);
    }
    ui.applyPermissions();
    ui.layout.load();
    renderSession();
    // Restarting after an installation needs them, wherever the system card is.
    loadSystemCommands();
    await Promise.all([loadSettings(), loadProfile()]);
  }

  async function handleConnected(data) {
    const signature = `${data.version}|${data.plugin_hash}`;
    // An updated server or plugin set may not match the loaded page any more. A plugin
    // installed again under the same version only shows by the restart.
    if (serverSignature && (serverSignature !== signature || isRestartExpected)) {
      window.location.reload();
      return;
    }
    if (serverSignature) ui.plugins.handleReconnect();
    serverSignature = signature;
    isSocketConnected = true;
    byId("offline-alert").hidden = true;
    state.permissions = Object.fromEntries(
      data.permissions.map((permission) => [permission.key, permission.needs]),
    );
    try {
      await identifyUser();
    } catch (error) {
      ui.run(Promise.reject(error), "Could not verify the login");
      return;
    }
    ui.files.invalidate();
    byId("splash").hidden = true;
    byId("app").hidden = false;
    byId("bottom-nav").hidden = false;
    showView();
    ui.updates.check();
  }

  function handleReauthentication({ reason }) {
    if (reason === "modified") {
      identifyUser()
        .then(showView)
        .catch(() => reloadPage());
    } else {
      reloadPage();
    }
  }

  function bindControls() {
    byId("job-start").addEventListener("click", () =>
      ui.run(OctoPrint.job.start(), "Could not start the print"),
    );
    byId("job-pause").addEventListener("click", () =>
      ui.run(OctoPrint.job.pause(), "Could not pause the print"),
    );
    byId("job-resume").addEventListener("click", () =>
      ui.run(OctoPrint.job.resume(), "Could not resume the print"),
    );
    byId("job-cancel").addEventListener("click", cancelPrint);
    byId("job-connect").addEventListener("click", connectPrinter);

    document
      .querySelectorAll("[data-jog]")
      .forEach((button) =>
        button.addEventListener("click", () =>
          jog(button.dataset.jog, Number(button.dataset.direction)),
        ),
      );
    document
      .querySelectorAll("[data-home]")
      .forEach((button) =>
        button.addEventListener("click", () =>
          ui.run(
            OctoPrint.printer.home(button.dataset.home.split(",")),
            "Could not home",
          ),
        ),
      );
    document
      .querySelectorAll("[data-extrude]")
      .forEach((button) =>
        button.addEventListener("click", () => extrude(Number(button.dataset.extrude))),
      );
    byId("fan-speed").addEventListener("input", (event) => {
      byId("fan-speed-value").textContent = `${event.target.value}%`;
    });
    byId("fan-set").addEventListener("click", () =>
      setFan(Number(byId("fan-speed").value)),
    );
    byId("fan-off").addEventListener("click", () => setFan(0));
    byId("motors-off").addEventListener("click", () =>
      ui.run(OctoPrint.control.sendGcode("M18"), "Could not turn the motors off"),
    );

    byId("heater-form").addEventListener("submit", (event) => {
      event.preventDefault();
      submitTarget(Number(byId("heater-target").value));
    });
    byId("heater-off").addEventListener("click", () => submitTarget(0));

    byId("connection-settings").addEventListener("change", changeConnection);
    byId("settings-open").addEventListener("click", openSettings);
    byId("settings-close").addEventListener("click", () =>
      byId("settings-drawer").close(),
    );
    byId("connection-connect").addEventListener("click", connectPrinter);
    byId("connection-disconnect").addEventListener("click", disconnectPrinter);
    ui.power.setDisconnect(disconnectPrinter);
    byId("system-open").addEventListener("click", () =>
      byId("system-drawer").showModal(),
    );
    byId("system-close").addEventListener("click", () => byId("system-drawer").close());
    byId("session-logout").addEventListener("click", logOut);

    byId("terminal-open").addEventListener("click", openTerminal);
    byId("terminal-close").addEventListener("click", () =>
      byId("terminal-drawer").close(),
    );
    byId("terminal-copy").addEventListener("click", copyTerminal);
    byId("terminal-form").addEventListener("submit", sendCommand);
    byId("terminal-filter").addEventListener("change", renderTerminal);
    const terminalSwitches = {
      "terminal-hide-sent": "shadcnUiHideSent",
      "terminal-hide-ok": "shadcnUiHideOk",
    };
    Object.entries(terminalSwitches).forEach(([id, preference]) => {
      byId(id).checked = ui.readPreference(preference, "false") === "true";
      byId(id).addEventListener("change", (event) => {
        ui.writePreference(preference, String(event.target.checked));
        renderTerminal();
      });
    });
    byId("terminal-pause").addEventListener("change", (event) =>
      setTerminalPaused(event.target.checked),
    );

    document
      .querySelectorAll("[data-goto]")
      .forEach((link) => link.addEventListener("click", goToBlock));
    byId("layout-open").addEventListener("click", () => ui.layout.open(() => showView()));

    // Phones never have room for several screens.
    byId("columns-field").hidden = isSmallScreen();
    const columnChoice = ui.readPreference("shadcnUiColumns", "auto");
    document.querySelectorAll("[name=columns]").forEach((input) => {
      input.checked = input.value === columnChoice;
      input.addEventListener("change", () => {
        ui.writePreference("shadcnUiColumns", input.value);
        showView();
      });
    });

    const theme = ui.readPreference("shadcnUiTheme", "auto");
    document.querySelectorAll("[name=theme]").forEach((input) => {
      input.checked = input.value === theme;
      input.addEventListener("change", () => {
        ui.writePreference("shadcnUiTheme", input.value);
        applyTheme(input.value);
      });
    });
    applyTheme(theme);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () =>
      applyTheme(ui.readPreference("shadcnUiTheme", "auto")),
    );
  }

  function connectSocket() {
    const socket = OctoPrint.socket;
    socket.onMessage("connected", ({ data }) => handleConnected(data));
    socket.onMessage("history", ({ data }) => handleHistory(data));
    socket.onMessage("current", ({ data }) => handleCurrent(data));
    socket.onMessage("event", ({ data }) => handleEvent(data));
    socket.onMessage("plugin", ({ data }) => {
      ui.plugins.handleMessage(data);
      ui.updates.handleMessage(data);
      ui.power.handleMessage(data);
      ui.history.handleMessage(data);
    });
    socket.onMessage("reauthRequired", ({ data }) => handleReauthentication(data));
    socket.onDisconnected = () => {
      isSocketConnected = false;
      byId("offline-alert").hidden = false;
      renderHeader();
      renderVideoSummary();
    };
    socket.connect();

    // Phones suspend the socket in the background. Reconnect right away on return.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      if (isSocketConnected) render();
      else socket.reconnect();
    });
  }

  // The choice is in the cookie by now; a clean address avoids re-sending it.
  if (window.location.search) {
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.hash,
    );
  }
  markPhone();
  bindControls();
  // The address may already have changed again while a slide settled, so the event decides.
  window.addEventListener("hashchange", (event) =>
    showView(new URL(event.newURL).hash.slice(1)),
  );
  window.addEventListener("resize", handleResize);
  byId("app").addEventListener("scroll", handleSlide, { passive: true });
  // Scroll events do not bubble; capturing them covers every scrolling area.
  document.addEventListener("scroll", handleScroll, { capture: true, passive: true });
  // Scrolling by hand takes over from a running slide.
  ["wheel", "pointerdown"].forEach((type) =>
    byId("app").addEventListener(
      type,
      () => {
        isSliding = false;
      },
      { passive: true },
    ),
  );
  byId("slide-left").addEventListener("click", () => slideBy(-1));
  byId("slide-right").addEventListener("click", () => slideBy(1));
  // Following a link to the current address changes nothing by itself.
  byId("bottom-nav").addEventListener("click", (event) => {
    if (event.target.closest("a")?.hash === window.location.hash) showView();
  });
  connectSocket();
})();
