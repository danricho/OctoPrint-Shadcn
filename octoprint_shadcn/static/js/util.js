/* Shared state, formatting, dialogs and permission helpers. */
(function () {
  "use strict";

  const config = window.shadcnUiConfig;
  const byId = (id) => document.getElementById(id);

  const state = {
    flags: {},
    stateText: "",
    stateError: "",
    job: null,
    progress: null,
    currentZ: null,
    temperatures: [],
    logs: [],
    settings: null,
    profile: null,
    user: null,
    permissions: {},
    // Names of the screens in sight, left to right. Phones only ever show one.
    views: ["status"],
  };

  // Creates an element. Children are nodes or text, never HTML, because file and
  // heater names come from outside.
  function createElement(tag, attributes, ...children) {
    const element = document.createElement(tag);
    Object.entries(attributes || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      element.setAttribute(key, value === true ? "" : value);
    });
    element.append(...children);
    return element;
  }

  function createIcon(name) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(namespace, "use");
    use.setAttribute("href", `#icon-${name}`);
    svg.append(use);
    return svg;
  }

  // Live values arrive twice a second. The next three functions leave the page alone where
  // nothing changed, because Safari can lose its scroll position over replaced content.

  // Sets the text of an element, keeping its text node.
  function setText(element, value) {
    const text = String(value ?? "");
    if (element.textContent === text) return;
    const node = element.firstChild;
    if (element.childNodes.length === 1 && node.nodeType === Node.TEXT_NODE) {
      node.data = text;
    } else {
      element.textContent = text;
    }
  }

  // Shows or hides an element.
  function setHidden(element, isHidden) {
    if (element.hidden !== Boolean(isHidden)) element.hidden = Boolean(isHidden);
  }

  // Swaps in the new children that differ from the current ones.
  function updateChildren(element, children) {
    if (element.childNodes.length !== children.length) {
      element.replaceChildren(...children);
      return;
    }
    children.forEach((child, index) => {
      const current = element.childNodes[index];
      if (!current.isEqualNode(child)) current.replaceWith(child);
    });
  }

  // Returns a card that can be moved between screens, or null when the page lacks it.
  function getBlock(name) {
    return document.querySelector(`[data-block="${name}"]`);
  }

  // Tells whether a card is in sight, on a screen or in the open settings, and permitted.
  function isInSight(name) {
    const block = getBlock(name);
    if (!block || block.classList.contains("is-forbidden")) return false;
    const view = block.closest("[data-view]");
    return view ? state.views.includes(view.dataset.view) : byId("settings-drawer").open;
  }

  // Finds an element in the leftmost screen in sight that has one the user may see.
  function findSlot(selector) {
    for (const name of state.views) {
      const slot = document.querySelector(
        `[data-view="${name}"] ${selector}:not(.is-forbidden)`,
      );
      if (slot) return slot;
    }
    return null;
  }

  function readPreference(key, fallback) {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writePreference(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      // Storage can be blocked in private mode; the preference is then not kept.
    }
  }

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined || seconds < 0) return "–";
    if (seconds < 60) return "< 1 min";
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
  }

  function formatSize(bytes) {
    if (bytes === null || bytes === undefined) return "";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let unit = 0;
    let value = bytes;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value.toFixed(value < 10 && unit ? 1 : 0)} ${units[unit]}`;
  }

  function toast(category, title, description) {
    const toaster = byId("toaster");
    if (toaster.showPopover) {
      // Showing it again puts it above a dialog that was opened later.
      const isShown = toaster.matches(":popover-open");
      if (isShown && document.querySelector("dialog[open]")) toaster.hidePopover();
      if (!toaster.matches(":popover-open")) toaster.showPopover();
    }
    toaster.toast?.({ category, title, description });
  }

  // Copies text and returns whether it worked. The modern clipboard API needs HTTPS, which
  // OctoPrint rarely has. While a dialog is open, the container must be inside it.
  function copyText(text, container) {
    const focused = document.activeElement;
    const area = createElement("textarea", { class: "copy-source", readonly: true });
    area.value = text;
    container.append(area);
    area.focus({ preventScroll: true });
    area.setSelectionRange(0, text.length);
    let isCopied = false;
    try {
      isCopied = document.execCommand("copy");
    } catch (error) {
      // The caller reports it.
    }
    area.remove();
    focused?.focus({ preventScroll: true });
    return isCopied;
  }

  // Turns a rejected request into a message. Uploads reject with an array.
  function describeError(error) {
    const request = Array.isArray(error) ? error[0] : error;
    if (!request || request.status === 0) return "OctoPrint could not be reached.";
    try {
      const body = JSON.parse(request.responseText);
      if (body.error) return body.error;
    } catch (parseError) {
      // Not JSON, fall through to the status code.
    }
    return `OctoPrint answered with status ${request.status}.`;
  }

  // Awaits a request and reports failure. Resolves to whether it succeeded.
  async function run(request, failureTitle, successTitle) {
    try {
      await request;
    } catch (error) {
      toast("error", failureTitle, describeError(error));
      return false;
    }
    if (successTitle) toast("success", successTitle);
    return true;
  }

  // Runs a request that OctoPrint refuses when the last login is too old. Asks for the
  // password then and tries once more. Resolves to whether the request succeeded.
  async function runWithFreshLogin(execute, failureTitle) {
    try {
      await execute();
      return true;
    } catch (error) {
      const request = Array.isArray(error) ? error[0] : error;
      if (request?.status !== 403) return run(Promise.reject(error), failureTitle);
    }
    const password = await askPassword();
    if (password === null) return false;
    const isLoggedIn = await run(
      OctoPrint.browser.login(state.user.name, password),
      "The password was not accepted",
    );
    return isLoggedIn && run(execute(), failureTitle);
  }

  // Shows the confirmation dialog and resolves to true or false.
  function confirmAction({ title, text, action, destructive }) {
    const dialog = byId("confirm-dialog");
    const yes = byId("confirm-yes");
    byId("confirm-title").textContent = title;
    byId("confirm-text").textContent = text || "";
    yes.textContent = action;
    if (destructive) yes.dataset.variant = "destructive";
    else delete yes.dataset.variant;

    return new Promise((resolve) => {
      let isConfirmed = false;
      yes.onclick = () => {
        isConfirmed = true;
        dialog.close();
      };
      byId("confirm-no").onclick = () => dialog.close();
      dialog.addEventListener("close", () => resolve(isConfirmed), { once: true });
      dialog.showModal();
    });
  }

  // Asks for the current user's password and resolves to it, or null if dismissed.
  function askPassword() {
    const dialog = byId("password-dialog");
    const input = byId("password-input");
    input.value = "";
    return new Promise((resolve) => {
      let password = null;
      byId("password-form").onsubmit = (event) => {
        event.preventDefault();
        password = input.value;
        dialog.close();
      };
      byId("password-cancel").onclick = () => dialog.close();
      dialog.addEventListener(
        "close",
        () => {
          input.value = "";
          resolve(password);
        },
        { once: true },
      );
      dialog.showModal();
    });
  }

  // Mirrors the needs check of OctoPrint's own login state view model.
  function hasPermission(key) {
    const alternatives = state.permissions[key];
    const userNeeds = state.user?.needs;
    if (!alternatives || !userNeeds) return false;
    return Object.entries(alternatives).some(
      ([method, values]) =>
        userNeeds[method] && values.every((value) => userNeeds[method].includes(value)),
    );
  }

  // Accepts several space-separated permissions, all of which are needed.
  function hasPermissions(keys) {
    return keys.split(" ").every(hasPermission);
  }

  function applyPermissions() {
    document.querySelectorAll("[data-permission]").forEach((element) => {
      element.classList.toggle(
        "is-forbidden",
        !hasPermissions(element.dataset.permission),
      );
    });
  }

  // A job in any phase other than paused: the print head must not be touched.
  function isBusy() {
    const flags = state.flags;
    return Boolean(
      flags.printing ||
      flags.pausing ||
      flags.resuming ||
      flags.cancelling ||
      flags.finishing,
    );
  }

  // Locks the controls that the printer's state rules out. During a print, the style sheet
  // also hides those marked with data-hidden-while-printing.
  function applyRequirements() {
    document.body.classList.toggle("is-printing", isBusy());
    const isOperational = Boolean(state.flags.operational);
    const fulfilled = {
      operational: isOperational,
      idle: isOperational && !isBusy(),
      "no-job": isOperational && !isBusy() && !state.flags.paused,
    };
    document.querySelectorAll("[data-requires]").forEach((element) => {
      element.disabled = !fulfilled[element.dataset.requires];
    });
  }

  function setProgressBar(id, percent) {
    const bar = byId(id);
    const clamped = Math.min(100, Math.max(0, percent || 0));
    const value = String(Math.round(clamped));
    if (bar.getAttribute("aria-valuenow") !== value) {
      bar.setAttribute("aria-valuenow", value);
    }
    bar.firstElementChild.style.width = `${clamped}%`;
  }

  window.shadcnUi = {
    config,
    state,
    byId,
    createElement,
    createIcon,
    setText,
    setHidden,
    updateChildren,
    getBlock,
    isInSight,
    findSlot,
    readPreference,
    writePreference,
    formatDuration,
    formatSize,
    toast,
    copyText,
    run,
    runWithFreshLogin,
    confirmAction,
    askPassword,
    hasPermission,
    hasPermissions,
    applyPermissions,
    applyRequirements,
    isBusy,
    setProgressBar,
  };
})();
