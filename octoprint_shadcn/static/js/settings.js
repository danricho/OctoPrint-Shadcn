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
  // An offset set during a print and the one the printer has stored, or null. Kept in the
  // browser, because the printer does not tell them apart and phones reload pages.
  let temporary = JSON.parse(ui.readPreference("shadcnUiTemporaryZOffset", "null"));
  // The last step sent during a print, until the printer reports its target, or null. Kept
  // in the browser too, because a step that is sent twice moves the nozzle twice.
  let sentStep = JSON.parse(ui.readPreference("shadcnUiZOffsetStep", "null"));
  // Whether a print was running at the last update.
  let wasLive = false;
  // The question the printer has not answered yet.
  let question = null;

  const round = (value) => Math.round(value * 100) / 100;
  const format = (value) => value.toFixed(2).replace("-", "−");
  const canRead = () => Boolean(state.flags.operational);
  const isReady = () =>
    Boolean(state.flags.operational) && !ui.isBusy() && !state.flags.paused;
  // During a print, also a paused one, a change moves the nozzle right away.
  const isLive = () => canRead() && !isReady();
  const isTemporary = () => saved !== null && saved === temporary?.value;

  function setTemporary(value) {
    temporary = value;
    ui.writePreference("shadcnUiTemporaryZOffset", JSON.stringify(value));
  }

  function setSentStep(value) {
    sentStep = value;
    ui.writePreference("shadcnUiZOffsetStep", JSON.stringify(value));
  }

  function describeStep(step) {
    return `${format(Math.abs(step))} mm ${step < 0 ? "closer to" : "farther from"}`;
  }

  const describeChange = (target) => describeStep(target - saved);

  // Tells whether the sent step belongs to an earlier print. The page may have been closed
  // when that ended.
  function isFromEarlierPrint({ file, printTime }) {
    if (isReady()) return true;
    if ((state.job?.file?.path ?? null) !== file) return true;
    return (state.progress?.printTime ?? Infinity) < printTime;
  }

  // Some firmware moves the nozzle without changing the offset it reports. The card would
  // then invite another step, so it stays locked until the print has ended.
  const isBlocked = () => !phase && saved !== null && sentStep !== null;

  function update() {
    if (!state.flags.operational && !phase) {
      saved = null;
      edited = null;
      message = "";
    }
    // A change that was chosen before a print must not be applied to it, nor the reverse.
    if (!phase && wasLive !== isLive()) {
      wasLive = isLive();
      edited = saved;
    }
    if (!phase && sentStep && canRead()) {
      if (saved === sentStep.target || isFromEarlierPrint(sentStep)) setSentStep(null);
    }
    let text = message;
    if (!canRead()) text = "Connect the printer to read the Z offset.";
    else if (isBlocked()) {
      text = `Locked until the print ends. The nozzle may have moved ${describeStep(sentStep.step)} the bed, but the printer reports ${format(saved)} mm. To move it back, send M290 Z${(-sentStep.step).toFixed(2)} once in the terminal.`;
    } else if (!text && isTemporary()) {
      text = `${format(saved)} mm is not saved. It also applies to the next prints, until the printer is turned off or restarts. Then it returns to ${format(temporary.stored)} mm.`;
    }
    const isLocked = !canRead() || Boolean(phase);
    const isChanged = edited !== null && edited !== saved;

    ui.setText(byId("z-offset-value"), edited === null ? "–" : `${format(edited)} mm`);
    ui.setText(byId("z-offset-message"), text);
    ui.setHidden(byId("z-offset-message"), !text);
    card.querySelectorAll("[data-z-step]").forEach((button) => {
      button.disabled = isLocked || isBlocked() || edited === null;
    });
    byId("z-offset-read").disabled = isLocked;
    byId("z-offset-save").disabled = isLocked || !(isChanged || isTemporary());
    ui.setText(byId("z-offset-save"), isLive() && isChanged ? "Apply" : "Save");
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
      OctoPrint.control.sendGcode(commands).then(null, () =>
        settle(
          reject,
          Object.assign(new Error("The command could not be sent to the printer."), {
            isUnsent: true,
          }),
        ),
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
    if (phase || !canRead()) return;
    saved = null;
    edited = null;
    setPhase("reading", "Reading from the printer…");
    try {
      saved = await ask("M851", parseOffset);
      edited = saved;
      // Another value means that the printer restarted or was changed elsewhere.
      if (saved !== null && !isTemporary()) setTemporary(null);
      let text = "";
      if (saved === null) {
        text = isReady()
          ? "The printer did not report a Z offset. This needs Marlin firmware and a bed probe."
          : "No answer yet. The printer may be heating. Read again later.";
      }
      setPhase(null, text);
    } catch (error) {
      setPhase(null, error.message);
    }
  }

  // Has the printer store its settings, and resolves to the text that describes the result.
  async function store(storedText) {
    const isStored = await ask("M500", parseStored);
    if (isStored) setTemporary(null);
    if (isStored === null) return "Set, but the printer did not confirm saving it.";
    if (isStored === false) {
      return "Set until the printer is switched off. Its firmware cannot save settings.";
    }
    return storedText;
  }

  // Sets the offset, and keeps it only after the printer has reported it back.
  async function save() {
    const target = edited;
    const isConfirmed = await ui.confirmAction({
      title: `Save a Z offset of ${format(target)} mm?`,
      text: `The nozzle will be ${describeChange(target)} the bed. This also saves any other unsaved settings in the printer.`,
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
      setPhase(null, await store("Saved. It applies the next time the printer homes."));
    } catch (error) {
      setPhase(null, error.message);
    }
  }

  // Stores the temporary offset, which the printer already uses.
  async function saveTemporary() {
    const isConfirmed = await ui.confirmAction({
      title: `Save the Z offset of ${format(saved)} mm?`,
      text: isLive()
        ? "A print is running. It may pause for a moment, which can leave a mark. This also saves any other unsaved settings in the printer."
        : "This also saves any other unsaved settings in the printer.",
      action: "Save",
    });
    if (!isConfirmed || phase || !isTemporary()) return;

    setPhase("saving", "Saving in the printer…");
    try {
      setPhase(null, await store("Saved."));
    } catch (error) {
      setPhase(null, error.message);
    }
  }

  // Moves the nozzle during a print. The offset stays temporary until it is saved.
  async function apply() {
    const start = saved;
    const target = edited;
    const isConfirmed = await ui.confirmAction({
      title: `Change the Z offset to ${format(target)} mm now?`,
      text: `The nozzle moves right away and will be ${describeChange(target)} the bed. Too low scrapes the bed, too high loosens the print. The change also applies to the next prints, until the printer is turned off. Save it afterwards to keep it.`,
      action: "Apply",
      destructive: true,
    });
    // The step is relative, so it only fits the offset and the print it was chosen for.
    if (!isConfirmed || phase || !isLive() || saved !== start) return;

    setPhase("applying", "Changing in the printer…");
    const step = round(target - start);
    setSentStep({
      step,
      target,
      file: state.job?.file?.path ?? null,
      printTime: state.progress?.printTime ?? 0,
    });
    const previous = isTemporary() ? temporary : null;
    const stored = previous ? previous.stored : start;
    // Remembered before the answer, because a late one only shows at the next reading.
    setTemporary(target === stored ? null : { value: target, stored });
    let reported = null;
    try {
      // An answer to an earlier question may still arrive first, so wait for the target.
      const isReached = await ask([`M290 Z${step.toFixed(2)}`, "M851"], (answer) => {
        if (/unknown command.*M290/i.test(answer)) {
          setSentStep(null);
          throw new Error("This printer's firmware cannot change it during a print.");
        }
        reported = parseOffset(answer) ?? reported;
        return reported === target ? true : undefined;
      });
      saved = reported;
      edited = saved;
      if (!isReached && reported !== null) setTemporary(previous);
      setPhase(
        null,
        reported === null
          ? "Sent, but not confirmed yet. The printer may be heating. Read again before you change more."
          : "",
      );
    } catch (error) {
      if (error.isUnsent) setSentStep(null);
      setTemporary(previous);
      edited = saved;
      setPhase(null, error.message);
    }
  }

  // The one button applies or saves, depending on what is left to do.
  function submit() {
    if (edited === saved) saveTemporary();
    else if (isLive()) apply();
    else save();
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
  byId("z-offset-save").addEventListener("click", submit);

  ui.settings = { show, update, handleLogs };
})();
