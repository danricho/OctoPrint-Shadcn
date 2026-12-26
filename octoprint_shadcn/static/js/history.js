/* Print history below the files, from the log that the plugin keeps on the server. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { byId, createElement } = ui;
  const pluginName = "octoprint_shadcn";
  // Prints shown at first, and added by every tap on "More".
  const pageSize = 6;
  const results = {
    done: { label: "Done", icon: "check", variant: "secondary" },
    cancelled: { label: "Cancelled", icon: "stop", variant: "outline" },
    failed: { label: "Failed", icon: "x", variant: "destructive" },
    unfinished: { label: "Not finished", icon: "x", variant: "outline" },
  };

  let limit = pageSize;
  // Only the answer to the latest request counts.
  let requestCount = 0;

  function createRow({ name, finished, duration, result }) {
    const { label, icon, variant } = results[result] || results.unfinished;
    const date = new Date(finished * 1000).toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const details = [duration ? ui.formatDuration(duration) : "", date];
    return createElement(
      "li",
      { class: "history-row" },
      createElement("span", { class: `file-icon is-${result}` }, ui.createIcon(icon)),
      createElement(
        "span",
        { class: "file-text" },
        createElement("strong", {}, name),
        createElement("span", { class: "muted" }, details.filter(Boolean).join(" · ")),
      ),
      createElement("span", { class: "badge", "data-variant": variant }, label),
    );
  }

  function showMessage(text) {
    ui.setText(byId("history-message"), text);
    ui.setHidden(byId("history-message"), !text);
  }

  async function load() {
    if (!ui.hasPermission("FILES_LIST")) return;
    requestCount += 1;
    const request = requestCount;
    let answer;
    try {
      answer = await OctoPrint.getWithQuery(`api/plugin/${pluginName}`, { limit });
    } catch (error) {
      console.warn("Print history:", error);
      if (request === requestCount) showMessage("The print history could not be loaded.");
      return;
    }
    if (request !== requestCount) return;
    const { prints, total } = answer;
    ui.updateChildren(byId("history-list"), prints.map(createRow));
    showMessage(total ? "" : "No prints yet.");
    ui.setHidden(byId("history-more"), prints.length >= total);
    ui.setText(byId("history-more"), `More (${total - prints.length})`);
  }

  function handleMessage({ plugin, data }) {
    if (plugin !== pluginName || data?.type !== "prints_changed") return;
    if (ui.state.views.includes("files")) load();
  }

  byId("history-more").addEventListener("click", () => {
    limit += pageSize;
    load();
  });
  byId("file-refresh").addEventListener("click", load);

  ui.history = { show: load, handleMessage };
})();
