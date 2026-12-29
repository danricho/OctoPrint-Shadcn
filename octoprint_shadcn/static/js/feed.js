/* Speed and flow of the printer in percent, under Marlin firmware. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId } = ui;
  const card = byId("feed-card");
  // Milliseconds without another tap before a new value is sent.
  const sendDelay = 500;
  // Milliseconds to wait for an answer before saying so. It may still come later.
  const answerTimeout = 15000;

  // Reported is the last value from the printer, target the one that was chosen here and is
  // not confirmed yet. Both are null while there is none.
  function createModifier(name, command, pattern, minimum, maximum) {
    const element = card.querySelector(`[data-feed="${name}"]`);
    return {
      command,
      pattern,
      minimum,
      maximum,
      element,
      reported: null,
      target: null,
      hasAnswer: false,
      sendTimer: null,
      answerTimer: null,
    };
  }

  // Marlin answers "FR:100%" to M220 and "echo:E0 Flow: 100%" to M221.
  const modifiers = [
    createModifier("speed", "M220", /^(?:echo:)?\s*FR:\s*(\d+)\s*%/i, 10, 300),
    createModifier(
      "flow",
      "M221",
      /^(?:echo:)?\s*(?:E\d+\s+)?Flow:\s*(\d+)\s*%/i,
      50,
      150,
    ),
  ];

  let message = "";
  let readTimer = null;
  // Whether the values were requested since the printer was connected.
  let isRequested = false;

  const getValue = (modifier) => modifier.target ?? modifier.reported;

  function clearTimers(modifier) {
    clearTimeout(modifier.sendTimer);
    clearTimeout(modifier.answerTimer);
    modifier.sendTimer = null;
    modifier.answerTimer = null;
  }

  // Forgets everything about a printer that is no longer connected.
  function reset() {
    clearTimeout(readTimer);
    isRequested = false;
    message = "";
    modifiers.forEach((modifier) => {
      clearTimers(modifier);
      modifier.reported = null;
      modifier.target = null;
    });
  }

  function update() {
    const isOperational = Boolean(state.flags.operational);
    if (!isOperational) reset();
    const text = isOperational ? message : "Connect the printer to change these.";
    ui.setText(byId("feed-message"), text);
    ui.setHidden(byId("feed-message"), !text);

    modifiers.forEach((modifier) => {
      const value = getValue(modifier);
      ui.setText(
        modifier.element.querySelector("output"),
        value === null ? "–" : `${value}%`,
      );
      modifier.element.querySelectorAll("[data-feed-step]").forEach((button) => {
        const step = Number(button.dataset.feedStep);
        const isAtLimit =
          step < 0 ? value <= modifier.minimum : value >= modifier.maximum;
        button.disabled = value === null || isAtLimit;
      });
      modifier.element.querySelector("[data-feed-reset]").disabled =
        value === null || value === 100;
    });
    if (isOperational && !isRequested && ui.isInSight("feed")) read();
  }

  // Asks the printer for both values. The answers arrive through handleLogs.
  async function read() {
    if (!state.flags.operational) return;
    isRequested = true;
    clearTimeout(readTimer);
    readTimer = setTimeout(() => {
      if (modifiers.every((modifier) => getValue(modifier) !== null)) return;
      message =
        "No answer yet. The printer may be heating, or its firmware is not Marlin.";
      update();
    }, answerTimeout);
    await ui.run(
      OctoPrint.control.sendGcode(modifiers.map(({ command }) => command)),
      "Could not read speed and flow",
    );
  }

  // Sets the chosen value and has the printer report it back.
  async function send(modifier) {
    const { command, target } = modifier;
    modifier.sendTimer = null;
    modifier.hasAnswer = false;
    modifier.answerTimer = setTimeout(() => expire(modifier), answerTimeout);
    const isSent = await ui.run(
      OctoPrint.control.sendGcode([`${command} S${target}`, command]),
      "Could not change the value",
    );
    // Another tap may have chosen a new value in the meantime.
    if (isSent || modifier.target !== target || modifier.sendTimer) return;
    clearTimers(modifier);
    modifier.target = null;
    update();
  }

  // Runs when the printer has not confirmed a value in time.
  function expire(modifier) {
    modifier.answerTimer = null;
    if (modifier.hasAnswer) {
      modifier.target = null;
      message = `The printer reports ${modifier.reported}% instead.`;
    } else {
      message = "Sent, but not confirmed yet. The printer may be heating.";
    }
    update();
  }

  function choose(modifier, value) {
    clearTimers(modifier);
    modifier.target = Math.min(modifier.maximum, Math.max(modifier.minimum, value));
    modifier.sendTimer = setTimeout(() => send(modifier), sendDelay);
    message = "";
    update();
  }

  // Takes over a reported value. While a new one is on its way, an answer to an earlier
  // question must not replace it.
  function receive(modifier, value) {
    modifier.reported = value;
    modifier.hasAnswer = true;
    if (modifier.sendTimer) return;
    if (modifier.answerTimer && value !== modifier.target) return;
    clearTimers(modifier);
    modifier.target = null;
    message = "";
  }

  // The printer's answers only arrive as lines of the terminal.
  function handleLogs(lines) {
    lines.forEach((line) => {
      const [, answer] = /^(?:Recv:|<<<)\s*(.*)$/.exec(line) || [];
      if (!answer) return;
      modifiers.forEach((modifier) => {
        const match = modifier.pattern.exec(answer);
        if (match) receive(modifier, Number(match[1]));
      });
    });
  }

  modifiers.forEach((modifier) => {
    modifier.element.querySelectorAll("[data-feed-step]").forEach((button) =>
      button.addEventListener("click", () => {
        choose(modifier, getValue(modifier) + Number(button.dataset.feedStep));
      }),
    );
    modifier.element
      .querySelector("[data-feed-reset]")
      .addEventListener("click", () => choose(modifier, 100));
  });

  ui.feed = { show: read, update, handleLogs };
})();
