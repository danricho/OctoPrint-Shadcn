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
  let disconnect = null;

  const stateTexts = {
    on: "On",
    off: "Off",
    unknown: "Not reachable",
    checking: "Checking…",
    "turning on": "Turning on…",
    "turning off": "Turning off…",
  };

  // Returns the latest reading that shows a hot or heating hotend, or null. Without a connection
  // it is the last one from before.
  function getHotReading() {
    const latest = state.temperatures[state.temperatures.length - 1];
    const hotends = Object.keys(latest || {})
      .filter((key) => /^tool\d+$/.test(key) && typeof latest[key]?.actual === "number")
      .map((key) => latest[key]);
    const temperature = Math.max(...hotends.map(({ actual }) => actual));
    const isHeating = hotends.some(({ target }) => target > 0);
    if (!isHeating && !(temperature >= safeTemperature)) return null;
    return { temperature, isHeating, time: latest.time };
  }

  function isConnected() {
    return !state.flags.closedOrError;
  }

  function hasJob() {
    return ui.isBusy() || Boolean(state.flags.paused);
  }

  // Tells why the power must stay on, or returns an empty text.
  function getLockReason() {
    if (hasJob()) return "Power stays on during a print.";
    return isConnected() ? "Disconnect the printer before turning it off." : "";
  }

  // Returns the text below the plugs. A hot hotend is only a warning.
  function getMessage() {
    if (!plugs.some((plug) => plug.state === "on")) return "";
    const isHot = !hasJob() && state.flags.operational && getHotReading();
    const warning = isHot ? "The hotend is hot, and its fan needs power." : "";
    return [warning, getLockReason()].filter(Boolean).join(" ");
  }

  // Returns the title and text of the question before the power is cut.
  function getQuestion(plug) {
    const reading = getHotReading();
    if (!reading) {
      return {
        title: `Turn off ${plug.label}?`,
        text: "This cuts the printer's power. OctoPrint cannot see the temperature now, so make sure that the hotend has cooled down.",
      };
    }
    const time = new Date(reading.time * 1000).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const heating = reading.isHeating ? " and its heater was on" : "";
    return {
      title: `Turn off ${plug.label} with a hot hotend?`,
      text: `The hotend was at ${Math.round(reading.temperature)} °C${heating} at ${time}, the last time OctoPrint could see it. Without power its fan stops, and the heat can clog or damage the hotend.`,
    };
  }

  function update() {
    if (!byId("power-card")) return;
    ui.setHidden(byId("power-card"), !plugs.length);
    const reason = getLockReason();
    plugs.forEach((plug, index) => {
      const row = byId("power-list").children[index];
      const [disconnectButton, button] = row.querySelectorAll("button");
      const isOn = plug.state === "on";
      ui.setText(row.querySelector(".muted"), stateTexts[plug.state]);
      let label = isOn ? "Turn off" : "Turn on";
      if (plug.state === "unknown") label = "Check again";
      ui.setText(button, label);
      ui.setHidden(disconnectButton, !isOn || !isConnected());
      disconnectButton.disabled = hasJob();
      button.disabled =
        !["on", "off", "unknown"].includes(plug.state) || (isOn && Boolean(reason));
    });
    const text = getMessage();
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
        const disconnectButton = createElement(
          "button",
          {
            type: "button",
            class: "btn",
            "data-variant": "outline",
            "data-permission": "CONNECTION",
          },
          "Disconnect",
        );
        disconnectButton.addEventListener("click", () => disconnect());
        return createElement(
          "div",
          { class: "power-row" },
          createElement(
            "div",
            {},
            createElement("strong", {}, plug.label),
            createElement("span", { class: "muted" }),
          ),
          createElement("span", {}, disconnectButton, button),
        );
      }),
    );
    ui.applyPermissions();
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
      ...getQuestion(plug),
      action: "Turn off",
      destructive: true,
    });
    // The printer may have been connected again while the question was open.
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

  // Receives the function that disconnects the printer.
  function setDisconnect(callback) {
    disconnect = callback;
  }

  ui.power = { load, update, handleMessage, setDisconnect };
})();
