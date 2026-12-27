/* The Z offset of a bed probe under Marlin firmware. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId } = ui;
  const card = byId("z-offset-card");
  // Milliseconds to wait for an answer. The printer may have to finish a movement first.
  const answerTimeout = 15000;

  // The offset in the printer and the edited one, in mm. Null while unknown.
  let saved = null;
  let edited = null;
  // "reading", "saving", or null when nothing is going on.
  let phase = null;
  let message = "";
  // The question the printer has not answered yet.
  let question = null;

  const round = (value) => Math.round(value * 100) / 100;
  const format = (value) => value.toFixed(2).replace("-", "−");
  const isReady = () =>
    Boolean(state.flags.operational) && !ui.isBusy() && !state.flags.paused;

  function update() {
    if (!state.flags.operational && !phase) {
      saved = null;
      edited = null;
      message = "";
    }
    let text = message;
    if (!state.flags.operational) text = "Connect the printer to read the Z offset.";
    else if (!isReady()) text = "The Z offset is locked during a print.";
    const isLocked = !isReady() || Boolean(phase);
    const isChanged = edited !== null && edited !== saved;

    ui.setText(byId("z-offset-value"), edited === null ? "–" : `${format(edited)} mm`);
    ui.setText(byId("z-offset-message"), text);
    ui.setHidden(byId("z-offset-message"), !text);
    card.querySelectorAll("[data-z-step]").forEach((button) => {
      button.disabled = isLocked || edited === null;
    });
    byId("z-offset-read").disabled = isLocked;
    byId("z-offset-save").disabled = isLocked || !isChanged;
    // Without an offset or a reason for that, the printer has only just become ready.
    if (saved === null && !text && !phase && ui.isInSight("z-offset")) read();
  }

  function setPhase(nextPhase, text) {
    phase = nextPhase;
    message = text;
    update();
  }

  // Sends commands and resolves to the first value that parse finds in the printer's
  // answers, or to null when none came in time. Parse may throw to report a refusal.
  function ask(commands, parse) {
    return new Promise((resolve, reject) => {
      const settle = (callback, value) => {
        if (question !== current) return;
        clearTimeout(timer);
        question = null;
        callback(value);
      };
      const current = {
        handle(line) {
          try {
            const value = parse(line);
            if (value !== undefined) settle(resolve, value);
          } catch (error) {
            settle(reject, error);
          }
        },
      };
      const timer = setTimeout(() => settle(resolve, null), answerTimeout);
      question = current;
      OctoPrint.control
        .sendGcode(commands)
        .then(null, () =>
          settle(reject, new Error("The command could not be sent to the printer.")),
        );
    });
  }

  // The printer's answers only arrive as lines of the terminal.
  function handleLogs(lines) {
    lines.forEach((line) => {
      const [, answer] = /^(?:Recv:|<<<)\s*(.*)$/.exec(line) || [];
      if (answer) question?.handle(answer);
    });
  }

  // Finds the offset in an answer to M851. The wording depends on the Marlin version:
  // "Probe Offset X-31.80 Y-40.50 Z-2.35", "M851 X-31.80 Y-40.50 Z-2.35 ; (mm)" or
  // "Probe Z Offset: -2.35".
  function parseOffset(answer) {
    if (/unknown command.*M851/i.test(answer)) {
      throw new Error("This printer's firmware has no Z offset for a bed probe.");
    }
    const range = /Z out of range \((.+?) to (.+?)\)/i.exec(answer);
    if (range) {
      throw new Error(`The printer only accepts ${range[1]} to ${range[2]} mm.`);
    }
    const match =
      /(?:Probe Offset|M851)\b.*\bZ\s*(-?\d+(?:\.\d+)?)/i.exec(answer) ||
      /Probe Z Offset:?\s*(-?\d+(?:\.\d+)?)/i.exec(answer);
    return match ? round(Number(match[1])) : undefined;
  }

  function parseStored(answer) {
    if (/EEPROM disabled|unknown command.*M500/i.test(answer)) return false;
    return /settings stored/i.test(answer) ? true : undefined;
  }

  async function read() {
    if (phase || !isReady()) return;
    saved = null;
    edited = null;
    setPhase("reading", "Reading from the printer…");
    try {
      saved = await ask("M851", parseOffset);
      edited = saved;
      setPhase(
        null,
        saved === null
          ? "The printer did not report a Z offset. This needs Marlin firmware and a bed probe."
          : "",
      );
    } catch (error) {
      setPhase(null, error.message);
    }
  }

  // Sets the offset, and keeps it only after the printer has reported it back.
  async function save() {
    const target = edited;
    const distance = format(Math.abs(target - saved));
    const direction = target < saved ? "closer to" : "farther from";
    const isConfirmed = await ui.confirmAction({
      title: `Save a Z offset of ${format(target)} mm?`,
      text: `The nozzle will be ${distance} mm ${direction} the bed. This also saves any other unsaved settings in the printer.`,
      action: "Save",
      destructive: target < saved,
    });
    // A print may have started while the question was open.
    if (!isConfirmed || phase || !isReady()) return;

    setPhase("saving", "Saving in the printer…");
    try {
      const reported = await ask([`M851 Z${target.toFixed(2)}`, "M851"], parseOffset);
      if (reported === null) {
        throw new Error("The printer did not confirm the Z offset. Read it again.");
      }
      saved = reported;
      if (reported !== target) {
        throw new Error(`The printer still reports ${format(reported)} mm.`);
      }
      const isStored = await ask("M500", parseStored);
      let text = "Saved. It applies the next time the printer homes.";
      if (isStored === null) text = "Set, but the printer did not confirm saving it.";
      if (isStored === false) {
        text =
          "Set until the printer is switched off. Its firmware cannot save settings.";
      }
      setPhase(null, text);
    } catch (error) {
      setPhase(null, error.message);
    }
  }

  function changeBy(step) {
    edited = round(edited + step);
    message = "";
    update();
  }

  // Reads the offset again when the card comes into sight, unless it is being edited.
  function show() {
    if (edited === saved) read();
  }

  // Closing the settings discards a change that was not saved.
  byId("settings-drawer").addEventListener("close", (event) => {
    if (phase || !event.target.contains(card)) return;
    edited = saved;
    update();
  });
  card
    .querySelectorAll("[data-z-step]")
    .forEach((button) =>
      button.addEventListener("click", () => changeBy(Number(button.dataset.zStep))),
    );
  byId("z-offset-read").addEventListener("click", read);
  byId("z-offset-save").addEventListener("click", save);

  ui.settings = { show, update, handleLogs };
})();
