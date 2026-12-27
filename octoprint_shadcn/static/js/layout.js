/* Order of the cards and the places each one is in, saved with the user's account. Every card
   exists once. With several places, it moves to the one in sight. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { state, byId, createElement } = ui;
  const settingKey = "shadcnUiLayout";
  const settingsKey = "settings-dialog";
  const drawer = byId("layout-drawer");
  const settingsDrawer = byId("settings-drawer");

  // Screens without a movable card, such as the G-code screen, are not part of layouts.
  // The areas are the elements that hold cards: the screens, and the settings dialog.
  const areas = Object.fromEntries(
    [...document.querySelectorAll("[data-view], [data-settings-cards]")]
      .filter((area) => area.querySelector(":scope > [data-block]"))
      .map((area) => [area.dataset.view || settingsKey, area]),
  );
  // A layout holds the names of the cards in each area, top to bottom. The page as it is
  // delivered has the standard one.
  const standardLayout = Object.fromEntries(
    Object.entries(areas).map(([key, area]) => [key, getBlockNames(area)]),
  );

  let current = standardLayout;
  let draft = null;
  let handleChange = null;

  function getBlockNames(area) {
    return [...area.querySelectorAll(":scope > [data-block]")].map(
      (block) => block.dataset.block,
    );
  }

  function getAreaTitle(key) {
    if (key === settingsKey) return "Settings";
    return document.querySelector(`#bottom-nav a[href="#${key}"] span`).textContent;
  }

  // The settings must not swallow their own button. Video needs a screen.
  function fits(name, key) {
    return key !== settingsKey || ui.getBlock(name).dataset.screensOnly === undefined;
  }

  function isPermitted(name) {
    return !ui.getBlock(name).classList.contains("is-forbidden");
  }

  // Lists the areas that have a card.
  function findAreas(layout, name) {
    return Object.keys(layout).filter((key) => layout[key].includes(name));
  }

  function copy(layout) {
    return JSON.parse(JSON.stringify(layout));
  }

  // Fits a saved layout to this page. Cards that no longer exist are dropped, and cards
  // that the layout does not know yet follow their neighbour in the standard layout.
  function complete(saved) {
    const layout = {};
    const known = Object.values(standardLayout).flat();
    Object.keys(standardLayout).forEach((key) => {
      const names = Array.isArray(saved?.[key]) ? saved[key] : [];
      layout[key] = [...new Set(names)].filter(
        (name) => known.includes(name) && fits(name, key),
      );
    });
    Object.entries(standardLayout).forEach(([key, names]) => {
      names.forEach((name, index) => {
        if (findAreas(layout, name).length) return;
        const before = names
          .slice(0, index)
          .reverse()
          .find((item) => layout[key].includes(item));
        layout[key].splice(before ? layout[key].indexOf(before) + 1 : 0, 0, name);
      });
    });
    return layout;
  }

  // Chooses the place for a card: the open settings, then the leftmost screen in sight. Out
  // of sight it stays where it is.
  function chooseArea(name) {
    const keys = findAreas(current, name);
    if (settingsDrawer.open && keys.includes(settingsKey)) return settingsKey;
    return (
      state.views.find((view) => keys.includes(view)) ||
      keys.find((key) => areas[key].contains(ui.getBlock(name))) ||
      keys[0]
    );
  }

  // Moves the cards to the places in sight. Runs whenever other places come into sight.
  function arrange() {
    const names = Object.keys(areas).flatMap((key) => getBlockNames(areas[key]));
    const places = new Map(names.map((name) => [name, chooseArea(name)]));
    Object.entries(areas).forEach(([key, area]) => {
      const wanted = current[key].filter((name) => places.get(name) === key);
      if (getBlockNames(area).join() === wanted.join()) return;
      const end = area.querySelector(":scope > [data-layout-end]");
      wanted.forEach((name) => area.insertBefore(ui.getBlock(name), end));
    });
  }

  // Tells whether a screen has a card for this user, also while that is somewhere else.
  function hasCards(view) {
    return Boolean(current[view]?.some(isPermitted));
  }

  // Tells where a link to a card leads: the name of a screen, or null for the settings.
  function findScreen(name) {
    const view = ui.getBlock(name).closest("[data-view]");
    if (view && ui.isInSight(name)) return view.dataset.view;
    return findAreas(current, name).find((key) => key !== settingsKey) || null;
  }

  function apply(layout) {
    current = layout;
    arrange();
    document.querySelectorAll("[data-goto]").forEach((link) => {
      link.setAttribute("href", `#${findScreen(link.dataset.goto) || "more"}`);
    });
  }

  // Applies the layout that came with the login. Guests have the standard one.
  function load() {
    byId("layout-open").hidden = !state.user?.name;
    apply(complete(state.user?.settings?.[settingKey]));
  }

  // ~~ Dialog

  // Lists the cards of an area that the user may see.
  function getPermitted(key) {
    return draft[key].filter(isPermitted);
  }

  // Swaps a card with the one above (-1) or below (1) in the same area.
  function moveBy(name, key, step) {
    const names = draft[key];
    const visible = getPermitted(key);
    const neighbour = visible[visible.indexOf(name) + step];
    if (!neighbour) return;
    const target = names.indexOf(neighbour);
    names.splice(names.indexOf(name), 1);
    names.splice(target, 0, name);
    render();
    // The rows are new, so the focus has to be set again.
    getRow(name, key)
      .querySelector(`[data-step="${step}"]`)
      .focus({ preventScroll: true });
  }

  function getRow(name, key) {
    return byId("layout-list").querySelector(`[data-area="${key}"] [data-row="${name}"]`);
  }

  // Runs an entry of the menu: "move" or "copy" with the area to put the card at the end
  // of, or "remove".
  function changePlace(name, key, choice) {
    const [action, target] = choice.split(":");
    if (action !== "copy") draft[key] = draft[key].filter((item) => item !== name);
    if (target) draft[target].push(name);
    render();
    if (target) getRow(name, target).scrollIntoView({ block: "nearest" });
  }

  function createMoveButton(name, key, step, isDisabled) {
    const direction = step < 0 ? "up" : "down";
    const button = createElement(
      "button",
      {
        type: "button",
        class: "btn",
        "data-variant": "outline",
        "data-size": "icon",
        "data-step": step,
        "aria-label": `Move ${ui.getBlock(name).dataset.blockTitle} ${direction}`,
        disabled: isDisabled,
      },
      ui.createIcon(direction),
    );
    button.addEventListener("click", () => moveBy(name, key, step));
    return button;
  }

  // Creates the menu that puts a card somewhere else, or in one more place.
  function createMenu(name, key) {
    const used = findAreas(draft, name);
    const free = Object.keys(areas).filter(
      (item) => !used.includes(item) && fits(name, item),
    );
    const createGroup = (label, action) =>
      createElement(
        "optgroup",
        { label },
        ...free.map((item) =>
          createElement("option", { value: `${action}:${item}` }, getAreaTitle(item)),
        ),
      );
    const menu = createElement(
      "select",
      {
        class: "select",
        "aria-label": `Place of ${ui.getBlock(name).dataset.blockTitle}`,
      },
      createElement("option", { value: "" }, "Place"),
    );
    if (free.length) {
      menu.append(createGroup("Move to", "move"), createGroup("Also show in", "copy"));
    }
    if (used.length > 1) {
      menu.append(createElement("option", { value: "remove" }, "Remove from here"));
    }
    menu.addEventListener("change", () => changePlace(name, key, menu.value));
    return menu;
  }

  function createRow(name, key, index, count) {
    const others = findAreas(draft, name).filter((item) => item !== key);
    const title = createElement("div", {}, ui.getBlock(name).dataset.blockTitle);
    if (others.length) {
      const text = `Also in ${others.map(getAreaTitle).join(", ")}`;
      title.append(createElement("span", { class: "muted" }, text));
    }
    return createElement(
      "li",
      { class: "layout-row", "data-row": name },
      title,
      createMenu(name, key),
      createMoveButton(name, key, -1, index === 0),
      createMoveButton(name, key, 1, index === count - 1),
    );
  }

  // Tells what an area without cards looks like.
  function describeEmpty(key) {
    const isKept =
      key === settingsKey || areas[key].querySelector(":scope > [data-layout-end]");
    return isKept ? "No cards" : "No cards, so this screen is hidden";
  }

  // Draws the draft.
  function render() {
    byId("layout-list").replaceChildren(
      ...Object.keys(areas).map((key) => {
        const names = getPermitted(key);
        const rows = names.map((name, index) =>
          createRow(name, key, index, names.length),
        );
        return createElement(
          "section",
          { "data-area": key },
          createElement("h3", {}, getAreaTitle(key)),
          rows.length
            ? createElement("ul", {}, ...rows)
            : createElement("p", { class: "muted" }, describeEmpty(key)),
        );
      }),
    );
  }

  // Opens the dialog. The callback runs after a new layout was applied.
  function open(onChange) {
    handleChange = onChange;
    draft = copy(current);
    render();
    drawer.showModal();
  }

  async function save() {
    const isStandard = JSON.stringify(draft) === JSON.stringify(standardLayout);
    const layout = draft;
    // Without an own layout, the user also gets later changes to the standard one.
    const value = isStandard ? null : layout;
    byId("layout-save").disabled = true;
    const isSaved = await ui.run(
      OctoPrint.access.users.saveSettings(state.user.name, { [settingKey]: value }),
      "Could not save the layout",
      "Layout saved",
    );
    byId("layout-save").disabled = false;
    if (!isSaved) return;
    state.user.settings = { ...state.user.settings, [settingKey]: value };
    apply(copy(layout));
    drawer.close();
    if (settingsDrawer.open) settingsDrawer.close();
    handleChange();
  }

  byId("layout-reset").addEventListener("click", () => {
    draft = copy(standardLayout);
    render();
  });
  byId("layout-cancel").addEventListener("click", () => drawer.close());
  byId("layout-save").addEventListener("click", save);

  ui.layout = { load, open, arrange, hasCards, findScreen };
})();
