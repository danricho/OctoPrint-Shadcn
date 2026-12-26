/* Switches the printer's smart plug through the TPLinkSmartplug plugin. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId, createElement } = ui;
  const pluginName = "tplinksmartplug";
  // Below this many °C the hotend does without its fan.
  const safeTemperature = 50;

  // The plugs set up in the plugin, each with its state: "on", "off", "unknown", "checking",
  // "turning on" or "turning off".
  let plugs = [];

  const stateTexts = {
    on: "On",
    off: "Off",
    unknown: "Not reachable",
    checking: "Checking…",
    "turning on": "Turning on…",
    "turning off": "Turning off…",
  };

  // Returns the latest reading of every hotend, or an empty list while it is unknown.
  function getHotends() {
    const latest = state.temperatures[state.temperatures.length - 1];
    if (!latest || !state.flags.operational) return [];
    return Object.keys(latest)
      .filter((key) => /^tool\d+$/.test(key) && typeof latest[key]?.actual === "number")
      .map((key) => latest[key]);
  }

  // Tells why the power must stay on, or returns an empty text.
  function getLockReason() {
    if (ui.isBusy() || state.flags.paused) return "Power stays on during a print.";
    const hotends = getHotends();
    if (hotends.some(({ target }) => target > 0)) {
      return "Turn the hotend off before the power.";
    }
    const hottest = Math.max(...hotends.map(({ actual }) => actual));
    if (hottest >= safeTemperature) {
      return `The hotend must cool below ${safeTemperature} °C first, because its fan needs power.`;
    }
    return "";
  }

  function update() {
    if (!byId("power-card")) return;
    ui.setHidden(byId("power-card"), !plugs.length);
    const reason = getLockReason();
    plugs.forEach((plug, index) => {
      const row = byId("power-list").children[index];
      const button = row.querySelector("button");
      const isOn = plug.state === "on";
      ui.setText(row.querySelector(".muted"), stateTexts[plug.state]);
      let label = isOn ? "Turn off" : "Turn on";
      if (plug.state === "unknown") label = "Check again";
      ui.setText(button, label);
      button.disabled =
        !["on", "off", "unknown"].includes(plug.state) || (isOn && Boolean(reason));
    });
    const text = plugs.some((plug) => plug.state === "on") ? reason : "";
    ui.setText(byId("power-message"), text);
    ui.setHidden(byId("power-message"), !text);
  }

  // Draws a row per plug. Their names only matter when there are several.
  function renderPlugs() {
    byId("power-list").replaceChildren(
      ...plugs.map((plug) => {
        const button = createElement("button", {
          type: "button",
          class: "btn",
          "data-variant": "outline",
        });
        button.addEventListener("click", () => handleClick(plug));
        return createElement(
          "div",
          { class: "power-row" },
          createElement(
            "div",
            {},
            createElement("strong", {}, plug.label),
            createElement("span", { class: "muted" }),
          ),
          button,
        );
      }),
    );
    update();
  }

  function sendCommand(command, parameters) {
    return OctoPrint.simpleApiCommand(pluginName, command, parameters);
  }

  function setState(plug, nextState) {
    plug.state = nextState;
    update();
  }

  async function check(plug) {
    setState(plug, "checking");
    let answer = null;
    try {
      answer = await sendCommand("checkStatus", { ip: plug.ip });
    } catch (error) {
      console.warn("Smart plug:", error);
    }
    // The plug may have been switched in the meantime.
    if (plug.state === "checking") setState(plug, readState(answer));
  }

  function readState(answer) {
    return ["on", "off"].includes(answer?.currentState) ? answer.currentState : "unknown";
  }

  // Loads the plugs from the plugin's settings and asks for their states.
  async function load() {
    const card = byId("power-card");
    if (!card || !ui.hasPermission(card.dataset.permission)) return;
    if (plugs.some((plug) => plug.state.startsWith("turning"))) return;
    let list;
    try {
      list = await sendCommand("getListPlug");
      // The plugin sends this list as text.
      if (typeof list === "string") list = JSON.parse(list);
    } catch (error) {
      console.warn("Smart plug:", error);
      return;
    }
    // A plug may have been switched while the list was on its way.
    if (plugs.some((plug) => plug.state.startsWith("turning"))) return;
    plugs = (Array.isArray(list) ? list : [])
      .filter(({ ip }) => ip)
      .map(({ ip, label }) => ({
        ip,
        label: label || ip,
        state: "checking",
      }));
    renderPlugs();
    plugs.forEach(check);
  }

  function handleClick(plug) {
    if (plug.state === "unknown") check(plug);
    else if (plug.state === "off") change(plug, "on");
    else if (plug.state === "on") turnOff(plug);
  }

  // Switches a plug, and reports when it does not take the wanted state.
  async function change(plug, wanted) {
    setState(plug, `turning ${wanted}`);
    let answer = null;
    const isSent = await ui.run(
      sendCommand(wanted === "on" ? "turnOn" : "turnOff", { ip: plug.ip }).then(
        (body) => {
          answer = body;
        },
      ),
      `Could not turn ${wanted} ${plug.label}`,
    );
    const isDone = readState(answer) === wanted;
    if (isSent && !isDone) {
      ui.toast(
        "error",
        `Could not turn ${wanted} ${plug.label}`,
        "The plug did not react.",
      );
    }
    setState(plug, readState(answer));
  }

  async function turnOff(plug) {
    if (getLockReason()) return;
    const isConfirmed = await ui.confirmAction({
      title: `Turn off ${plug.label}?`,
      text: getHotends().length
        ? "This cuts the printer's power."
        : "This cuts the printer's power. OctoPrint cannot see the temperature now, so make sure that the hotend has cooled down.",
      action: "Turn off",
      destructive: true,
    });
    // A print may have started while the question was open.
    if (!isConfirmed || plug.state !== "on") return;
    const reason = getLockReason();
    if (reason) {
      ui.toast("error", "The power stays on", reason);
      return;
    }
    change(plug, "off");
  }

  // Follows plugs that were switched somewhere else.
  function handleMessage({ plugin, data }) {
    if (plugin !== pluginName || !data?.ip) return;
    const plug = plugs.find(({ ip }) => ip === data.ip);
    if (!plug || !data.currentState || plug.state.startsWith("turning")) return;
    setState(plug, readState(data));
  }

  ui.power = { load, update, handleMessage };
})();
