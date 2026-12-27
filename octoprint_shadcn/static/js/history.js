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

  function getPhotoUrl(id) {
    return `${ui.config.baseUrl}api/plugin/${pluginName}?photo=${id}`;
  }

  // Turns a picture upright. The letters say what the camera's settings ask for.
  function getTransform(orientation) {
    const parts = { r: "rotate(-90deg)", h: "scaleX(-1)", v: "scaleY(-1)" };
    return Object.keys(parts)
      .filter((letter) => orientation.includes(letter))
      .map((letter) => parts[letter])
      .join(" ");
  }

  // Creates the small picture of a row, with the result in its corner.
  function createThumbnail({ id, photo, result }, icon) {
    const image = createElement("img", {
      src: getPhotoUrl(id),
      alt: "",
      loading: "lazy",
      style: `transform: ${getTransform(photo) || "none"}`,
    });
    return createElement(
      "span",
      { class: "photo-thumbnail" },
      image,
      createElement("span", { class: `photo-result is-${result}` }, ui.createIcon(icon)),
    );
  }

  function openPhoto({ id, name, photo }, details) {
    ui.setText(byId("photo-title"), name);
    ui.setText(byId("photo-details"), details);
    byId("photo-image").src = getPhotoUrl(id);
    byId("photo-image").style.transform = getTransform(photo);
    byId("photo-frame").dataset.rotated = photo.includes("r");
    byId("photo-drawer").showModal();
  }

  function createRow(item) {
    const { name, finished, duration, result, photo } = item;
    const { label, icon, variant } = results[result] || results.unfinished;
    const date = new Date(finished * 1000).toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const details = [duration ? ui.formatDuration(duration) : "", date]
      .filter(Boolean)
      .join(" · ");
    // Without a picture this is null. An upright picture has an empty text.
    const hasPhoto = typeof photo === "string";
    const parts = [
      hasPhoto
        ? createThumbnail(item, icon)
        : createElement("span", { class: `file-icon is-${result}` }, ui.createIcon(icon)),
      createElement(
        "span",
        { class: "file-text" },
        createElement("strong", {}, name),
        createElement("span", { class: "muted" }, details),
      ),
      createElement("span", { class: "badge", "data-variant": variant }, label),
    ];
    if (!hasPhoto) return createElement("li", { class: "history-row" }, ...parts);
    const button = createElement("button", { type: "button" }, ...parts);
    button.addEventListener("click", () => openPhoto(item, `${label} · ${details}`));
    return createElement("li", {}, button);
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
    if (ui.isInSight("history")) load();
  }

  byId("history-more").addEventListener("click", () => {
    limit += pageSize;
    load();
  });
  byId("photo-close").addEventListener("click", () => byId("photo-drawer").close());
  byId("file-refresh").addEventListener("click", load);

  ui.history = { show: load, handleMessage };
})();
