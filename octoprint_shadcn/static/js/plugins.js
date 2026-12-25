/* Installs a plugin from a zip file through OctoPrint's bundled Plugin Manager. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId } = ui;

  // "uploading", "installing", or null when nothing is going on.
  let phase = null;
  let fileName = "";
  let message = "";
  let needsRestart = false;
  let restart = null;

  const isActive = () => Boolean(phase);
  const hasJob = () => ui.isBusy() || Boolean(state.flags.paused);
  const isLocked = () => isActive() || hasJob() || ui.updates.isActive();

  // Draws the card. Installing is locked during a job, which Plugin Manager itself does
  // not check for uploaded files.
  function update() {
    if (!byId("plugin-card")) return;
    let text = message;
    if (!phase && hasJob()) {
      text = `${message} ${needsRestart ? "Restart" : "Install"} after the print.`.trim();
    }
    byId("plugin-choose").disabled = isLocked();
    ui.setHidden(byId("plugin-bar"), phase !== "uploading");
    ui.setText(byId("plugin-message"), text);
    ui.setHidden(byId("plugin-message"), !text);
    ui.setHidden(byId("plugin-restart"), !needsRestart || !restart || hasJob());
  }

  // Takes over the restart command, or null when the user has none.
  function setRestart(command) {
    restart = command;
    update();
  }

  function setPhase(nextPhase, text) {
    phase = nextPhase;
    message = text;
    update();
    // Updating is locked during an installation.
    ui.updates.update();
  }

  function finish(text) {
    setPhase(null, text);
  }

  async function install(file) {
    if (isLocked()) return;
    const isConfirmed = await ui.confirmAction({
      title: "Install this plugin?",
      text: `${file.name} gets full access to OctoPrint. Only install files you trust.`,
      action: "Install",
    });
    // A print may have started while the question was open.
    if (!isConfirmed || isLocked()) return;

    fileName = file.name;
    needsRestart = false;
    ui.setProgressBar("plugin-bar", 0);
    setPhase("uploading", `Uploading ${fileName}…`);
    const isUploaded = await ui.runWithFreshLogin(() => {
      const request = OctoPrint.upload("plugin/pluginmanager/upload_file", file);
      request.progress(({ loaded, total }) =>
        ui.setProgressBar("plugin-bar", total ? (loaded / total) * 100 : 0),
      );
      return request;
    }, "Could not upload the plugin");
    // The result can overtake the answer to the upload.
    if (phase !== "uploading") return;
    if (!isUploaded) {
      finish("Nothing was installed.");
      return;
    }
    setPhase("installing", `Installing ${fileName}… This can take a few minutes.`);
  }

  // Shows how the installation ended. Other browsers may install plugins as well.
  function handleMessage({ plugin, data }) {
    if (plugin !== "pluginmanager" || !phase) return;
    if (data?.type !== "result" || data.action !== "install") return;
    const source = String(data.source ?? "");
    if (phase === "uploading" && !source.endsWith(fileName)) return;

    if (!data.result) {
      // The reason names the temporary copy on the server.
      const reason = String(data.reason || "OctoPrint gave no reason.");
      const text = source ? reason.replaceAll(source, fileName) : reason;
      finish(`Installation failed. ${text}`);
      ui.toast("error", "Installation failed", fileName);
      return;
    }
    const name = data.plugin?.name
      ? `${data.plugin.name} ${data.plugin.version || ""}`.trim()
      : fileName;
    needsRestart = Boolean(data.needs_restart);
    finish(`${name} installed.${needsRestart ? " Restart OctoPrint to use it." : ""}`);
    ui.toast("success", "Plugin installed", name);
  }

  // The result is only sent once, so it is lost when the connection was down.
  function handleReconnect() {
    if (phase !== "installing") return;
    finish(
      "The connection was interrupted, so the result is unknown. Check the plugin's version in the standard interface.",
    );
  }

  if (byId("plugin-card")) {
    byId("plugin-choose").addEventListener("click", () => byId("plugin-input").click());
    byId("plugin-input").addEventListener("change", (event) => {
      const [file] = event.target.files;
      event.target.value = "";
      if (file) install(file);
    });
    byId("plugin-restart").addEventListener("click", () => restart?.());
  }

  ui.plugins = { isActive, update, setRestart, handleMessage, handleReconnect };
})();
