/* Announces and installs new versions of this plugin through OctoPrint's bundled Software
   Update plugin. Other updates stay in the standard interface. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId } = ui;
  const target = "octoprint_shadcn";
  // Same patience as the standard interface.
  const restartTimeout = 60000;

  // OctoPrint's answer about this plugin while a newer version exists, or null.
  let release = null;
  // "updating", "restarting", "restart-needed", or null when nothing is going on.
  let phase = null;
  let message = "";
  let failure = "";
  let restart = null;
  let restartTimer = null;

  const isActive = () => phase === "updating" || phase === "restarting";
  const hasJob = () => ui.isBusy() || Boolean(state.flags.paused);
  const getVersion = () => release?.information?.remote?.value || "";

  function getHint() {
    if (phase || !release) return "";
    if (!ui.hasPermission("PLUGIN_SOFTWAREUPDATE_UPDATE")) {
      return "Ask an administrator to install it.";
    }
    if (!release.updatePossible) return "OctoPrint cannot install it by itself.";
    return hasJob() ? "Install it after the print." : "";
  }

  function update() {
    if (!byId("update-card")) return;
    const text = [message, getHint()].filter(Boolean).join(" ");
    const isAnnounced =
      state.settings?.plugins?.softwareupdate?.notify_users !== false && !phase;
    ui.setHidden(byId("update-card"), !release && !phase);
    ui.setHidden(byId("update-dot"), !release || !isAnnounced);
    ui.setText(
      byId("update-version"),
      release ? `Shadcn UI ${release.displayVersion} to ${getVersion()}` : "Shadcn UI",
    );
    ui.setText(byId("update-message"), text);
    ui.setHidden(byId("update-message"), !text);
    ui.setHidden(byId("update-start"), Boolean(phase) || !release?.updatePossible);
    byId("update-start").disabled = hasJob() || ui.plugins.isActive();
    ui.setHidden(
      byId("update-restart"),
      phase !== "restart-needed" || !restart || hasJob(),
    );
    const notes = release?.releaseNotes || "";
    const hasNotes = /^https?:/.test(notes);
    if (hasNotes && byId("update-notes").href !== notes)
      byId("update-notes").href = notes;
    ui.setHidden(byId("update-notes"), !hasNotes);
  }

  function setPhase(nextPhase, text) {
    clearTimeout(restartTimer);
    phase = nextPhase;
    message = text;
    update();
    // Installing from a file is locked during an update.
    ui.plugins.update();
  }

  // Takes over the restart command, or null when the user has none.
  function setRestart(command) {
    restart = command;
    update();
  }

  // Asks OctoPrint, which looks on GitHub about once a day and remembers the answer.
  // Runs on every connection, so it also catches up on messages missed in between.
  async function check() {
    if (!byId("update-card") || !ui.hasPermission("PLUGIN_SOFTWAREUPDATE_CHECK")) return;
    let answer;
    try {
      answer = await OctoPrint.getWithQuery("plugin/softwareupdate/check", {
        targets: target,
      });
    } catch (error) {
      // Not worth a message: the next connection asks again.
      console.warn("Update check:", error);
      return;
    }
    const entry = answer?.information?.[target];
    const isOffered = entry?.updateAvailable && !entry.disabled;
    release = isOffered && entry.compatible !== false ? entry : null;
    if (phase === "updating" && answer?.status !== "inProgress") setPhase(null, "");
    else update();
  }

  async function start() {
    if (phase || !release || hasJob() || ui.plugins.isActive()) return;
    const isConfirmed = await ui.confirmAction({
      title: `Update to ${getVersion()}?`,
      text: "OctoPrint installs the new version and then restarts. Do not start a print until it is back.",
      action: "Update",
    });
    // A print may have started while the question was open.
    if (!isConfirmed || phase || !release || hasJob() || ui.plugins.isActive()) return;

    failure = "";
    setPhase("updating", `Installing ${getVersion()}… This can take a few minutes.`);
    let answer;
    const isStarted = await ui.run(
      OctoPrint.postJson("plugin/softwareupdate/update", { targets: [target] }).then(
        (body) => {
          answer = body;
        },
      ),
      "Could not start the update",
    );
    if (phase !== "updating") return;
    if (!isStarted) setPhase(null, "The update was not started.");
    // OctoPrint sets updates aside when a print has started in the meantime.
    else if (answer?.queued) setPhase(null, "OctoPrint installs it after the print.");
    else if (!answer?.order?.includes(target)) {
      setPhase(null, "OctoPrint did not start the update.");
    }
  }

  function finishUpdate(type, results) {
    if (results?.[target]?.[0] !== "success") {
      setPhase(null, `The update failed. ${failure}`.trim());
      ui.toast("error", "Update failed", failure);
      return;
    }
    if (type === "restarting") {
      setPhase("restarting", "Update installed. OctoPrint is restarting…");
      restartTimer = setTimeout(
        () => setPhase("restart-needed", "OctoPrint did not restart by itself."),
        restartTimeout,
      );
      return;
    }
    setPhase("restart-needed", "Update installed. Restart OctoPrint to use it.");
    ui.toast("success", "Update installed");
  }

  // Follows an update, also one that another browser has started.
  function handleMessage({ plugin, data }) {
    if (plugin !== "softwareupdate" || !data) return;
    const { type, data: details } = data;
    if (type === "update_versions") {
      check();
    } else if (type === "updating" && details?.target === target) {
      failure = "";
      setPhase("updating", `Installing ${details.version}… This can take a few minutes.`);
    } else if (type === "update_failed" && details?.target === target) {
      const { reason } = details;
      const isKnown = typeof reason === "string" && reason !== "unknown";
      failure = isKnown ? `${reason}.` : "See octoprint.log for the reason.";
    } else if (type === "restart_failed" && phase === "restarting") {
      setPhase("restart-needed", "OctoPrint could not restart by itself.");
    } else if (
      phase === "updating" &&
      ["restarting", "restart_manually", "restart_failed", "success", "error"].includes(
        type,
      )
    ) {
      finishUpdate(type, details?.results);
    }
  }

  if (byId("update-card")) {
    byId("update-start").addEventListener("click", start);
    byId("update-restart").addEventListener("click", () => restart?.());
  }

  ui.updates = { isActive, check, update, setRestart, handleMessage };
})();
