/* File browser: list, search, upload, print, delete. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { byId, createElement } = ui;
  // Files shown at first, and added by every tap on "More". Folders are always shown.
  const pageSize = 6;

  let storages = {};
  let storageKey = ui.readPreference("shadcnUiStorage", "local");
  let folderPath = "";
  let visibleCount = pageSize;
  let selected = null;
  let isStale = true;
  let isLoaded = false;
  let isUploading = false;
  let reloadTimer = null;

  const isVisible = () => ui.state.views.includes("files");
  const getStorage = () => storages[storageKey];

  // Walks to the open folder. Returns null when it no longer exists.
  function findFolder(path) {
    let entries = getStorage()?.files || [];
    for (const name of path ? path.split("/") : []) {
      const folder = entries.find((item) => item.type === "folder" && item.name === name);
      if (!folder) return null;
      entries = folder.children || [];
    }
    return entries;
  }

  function flatten(entries) {
    return entries.flatMap((entry) =>
      entry.type === "folder" ? flatten(entry.children || []) : [entry],
    );
  }

  function sortEntries(entries) {
    const comparers = {
      name: (a, b) => a.display.localeCompare(b.display, undefined, { numeric: true }),
      date: (a, b) => (b.date || 0) - (a.date || 0),
      size: (a, b) => (b.size || 0) - (a.size || 0),
    };
    const compare = comparers[byId("file-sort").value];
    const isFile = (entry) => entry.type !== "folder";
    return [...entries].sort((a, b) => isFile(a) - isFile(b) || compare(a, b));
  }

  function describeEntry(entry) {
    if (entry.type === "folder") {
      const count = flatten(entry.children || []).length;
      return `${count} ${count === 1 ? "file" : "files"}`;
    }
    const estimate = entry.gcodeAnalysis?.estimatedPrintTime;
    return [
      estimate ? ui.formatDuration(estimate) : "",
      ui.formatSize(entry.size),
      entry.date ? new Date(entry.date * 1000).toLocaleDateString() : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function createRow(entry) {
    const isFolder = entry.type === "folder";
    const thumbnail = entry.refs?.thumbnail;
    const picture = thumbnail
      ? createElement("img", { src: thumbnail, alt: "", loading: "lazy" })
      : createElement(
          "span",
          { class: "file-icon" },
          ui.createIcon(isFolder ? "folder" : "file"),
        );
    const text = createElement(
      "span",
      { class: "file-text" },
      createElement("strong", {}, entry.display),
      createElement("span", { class: "muted" }, describeEntry(entry)),
    );
    const button = createElement("button", { type: "button" }, picture, text);
    if (isFolder) button.append(ui.createIcon("right"));
    button.addEventListener("click", () => {
      if (isFolder) openFolder(entry.path);
      else openFile(entry);
    });
    return createElement("li", {}, button);
  }

  function render() {
    const storage = getStorage();
    const query = byId("file-search").value.trim().toLowerCase();
    let entries = findFolder(folderPath);
    if (entries === null) {
      folderPath = "";
      entries = findFolder("");
    }
    if (query) {
      entries = flatten(storage?.files || []).filter((entry) =>
        entry.display.toLowerCase().includes(query),
      );
    }

    const folderCount = entries.filter((entry) => entry.type === "folder").length;
    const shown = sortEntries(entries).slice(0, folderCount + visibleCount);
    byId("file-list").replaceChildren(...shown.map(createRow));
    byId("file-more").hidden = shown.length === entries.length;
    byId("file-more").textContent = `More (${entries.length - shown.length})`;
    const empty = byId("file-empty");
    empty.hidden = entries.length > 0;
    if (query) empty.textContent = "No files match your search.";
    else empty.textContent = isLoaded ? "This folder is empty." : "Loading files…";

    byId("folder-up").hidden = !folderPath || Boolean(query);
    byId("folder-path").textContent = folderPath;
    byId("file-upload").disabled = isUploading || !storage?.capabilities?.write_file;
    byId("file-usage").textContent = storage?.usage
      ? `${ui.formatSize(storage.usage.free)} free of ${ui.formatSize(storage.usage.total)}`
      : "";
  }

  function renderStorages() {
    const picker = byId("file-storage");
    const items = Object.values(storages);
    if (!getStorage()) storageKey = storages.local ? "local" : items[0]?.key;
    picker.replaceChildren(
      ...items.map((item) => createElement("option", { value: item.key }, item.name)),
    );
    picker.value = storageKey;
    picker.hidden = items.length < 2;
  }

  async function load(force) {
    if (!ui.hasPermission("FILES_LIST")) return;
    isStale = false;
    try {
      storages = await OctoPrint.files.list(true, force);
      isLoaded = true;
      renderStorages();
      render();
    } catch (error) {
      isStale = true;
      ui.run(Promise.reject(error), "Could not load the files");
    }
  }

  // Draws the list from its start again, after a search or in another order.
  function restart() {
    visibleCount = pageSize;
    render();
  }

  function openFolder(path) {
    folderPath = path;
    byId("file-search").value = "";
    restart();
    byId("app").scrollTop = 0;
  }

  // Only machine code can be printed; models are listed too.
  function updateFileActions() {
    if (!selected) return;
    const isPrintable = selected.type === "machinecode";
    const isReady = Boolean(ui.state.flags.ready);
    byId("file-print").hidden = !isPrintable;
    byId("file-load").hidden = !isPrintable;
    byId("file-print").disabled = !isReady;
    byId("file-load").disabled = !isReady;
  }

  function openFile(entry) {
    selected = entry;
    byId("file-title").textContent = entry.display;
    byId("file-details").textContent = describeEntry(entry);
    const thumbnail = byId("file-thumbnail");
    thumbnail.hidden = !entry.refs?.thumbnail;
    if (entry.refs?.thumbnail) thumbnail.src = entry.refs.thumbnail;
    else thumbnail.removeAttribute("src");
    const download = byId("file-download");
    download.hidden = !entry.refs?.download;
    if (entry.refs?.download) download.href = entry.refs.download;
    byId("file-delete").hidden = !getStorage()?.capabilities?.remove_file;
    updateFileActions();
    byId("file-drawer").showModal();
  }

  async function selectFile(shouldPrint) {
    const entry = selected;
    byId("file-drawer").close();
    const isDone = await ui.run(
      OctoPrint.files.select(entry.origin, entry.path, shouldPrint),
      shouldPrint ? "Could not start the print" : "Could not load the file",
    );
    if (isDone) window.location.hash = "#status";
  }

  async function deleteFile() {
    const entry = selected;
    byId("file-drawer").close();
    const isConfirmed = await ui.confirmAction({
      title: "Delete this file?",
      text: `${entry.display} will be permanently deleted.`,
      action: "Delete",
      destructive: true,
    });
    if (!isConfirmed) return;
    const isDone = await ui.run(
      OctoPrint.files.delete(entry.origin, entry.path),
      "Could not delete the file",
      "File deleted",
    );
    if (isDone) load();
  }

  // Uploads one file into the open folder. Resolves to whether it was stored.
  async function uploadFile(file, target) {
    const isSupported = ui.config.extensions.some((extension) =>
      file.name.toLowerCase().endsWith(extension.toLowerCase()),
    );
    if (!isSupported) {
      ui.toast("error", "File type not supported", file.name);
      return false;
    }

    let check;
    try {
      check = await OctoPrint.files.exists(target.storage, target.path, file.name);
    } catch (error) {
      return ui.run(Promise.reject(error), "Could not upload the file");
    }
    if (check.exists) {
      const isConfirmed = await ui.confirmAction({
        title: "Replace the existing file?",
        text: `${file.name} already exists in this folder.`,
        action: "Replace",
        destructive: true,
      });
      if (!isConfirmed) return false;
    }

    byId("upload-label").textContent = `Uploading ${file.name}`;
    ui.setProgressBar("upload-bar", 0);
    const request = OctoPrint.files.upload(target.storage, file, { path: target.path });
    request.progress(({ loaded, total }) =>
      ui.setProgressBar("upload-bar", total ? (loaded / total) * 100 : 0),
    );
    return ui.run(request, "Could not upload the file");
  }

  async function uploadFiles(files) {
    if (isUploading || !files.length) return;
    isUploading = true;
    // Fixed up front, so browsing elsewhere does not redirect later files.
    const target = { storage: storageKey, path: folderPath };
    byId("upload-status").hidden = false;
    byId("upload-label").textContent = "Preparing upload…";
    render();
    let count = 0;
    for (const file of files) {
      if (await uploadFile(file, target)) count += 1;
    }
    isUploading = false;
    byId("upload-status").hidden = true;
    if (count)
      ui.toast("success", count === 1 ? "File uploaded" : `${count} files uploaded`);
    load();
  }

  // Called when files changed on the server. Bursts lead to one reload.
  function invalidate() {
    isStale = true;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      if (isVisible() && isStale) load();
    }, 500);
  }

  function show() {
    render();
    if (isStale) load();
  }

  byId("file-search").addEventListener("input", restart);
  byId("file-sort").value = ui.readPreference("shadcnUiSort", "date");
  byId("file-sort").addEventListener("change", (event) => {
    ui.writePreference("shadcnUiSort", event.target.value);
    restart();
  });
  byId("file-more").addEventListener("click", () => {
    visibleCount += pageSize;
    render();
  });
  byId("file-storage").addEventListener("change", (event) => {
    storageKey = event.target.value;
    ui.writePreference("shadcnUiStorage", storageKey);
    openFolder("");
  });
  byId("file-refresh").addEventListener("click", () => load(true));
  byId("folder-up").addEventListener("click", () =>
    openFolder(folderPath.split("/").slice(0, -1).join("/")),
  );
  byId("file-upload").addEventListener("click", () => byId("file-input").click());
  byId("file-input").addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    uploadFiles(files);
  });
  byId("file-print").addEventListener("click", () => selectFile(true));
  byId("file-load").addEventListener("click", () => selectFile(false));
  byId("file-delete").addEventListener("click", deleteFile);

  ui.files = { show, invalidate, updateFileActions };
})();
