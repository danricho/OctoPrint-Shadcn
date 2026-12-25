/* Shows the plugin's changelog in a drawer. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const { byId, createElement } = ui;
  const content = byId("changelog-content");
  let isLoaded = false;

  // Turns bold text, code and web links into nodes. Links to other files of the
  // repository lead nowhere from here and stay plain text.
  function parseInline(text) {
    const pattern = /\*\*(.+?)\*\*|`(.+?)`|\[(.+?)\]\((.+?)\)/g;
    const nodes = [];
    let position = 0;
    for (const match of text.matchAll(pattern)) {
      const [whole, bold, code, label, address] = match;
      nodes.push(text.slice(position, match.index));
      if (bold) nodes.push(createElement("strong", {}, bold));
      else if (code) nodes.push(createElement("code", {}, code));
      else if (/^https?:/.test(address)) {
        const attributes = { href: address, target: "_blank", rel: "noopener" };
        nodes.push(createElement("a", { class: "text-link", ...attributes }, label));
      } else nodes.push(label);
      position = match.index + whole.length;
    }
    nodes.push(text.slice(position));
    return nodes.filter(Boolean);
  }

  // Reads the few kinds of Markdown the changelog uses: headings, lists and paragraphs.
  // The introduction before the first version is left out.
  function parseChangelog(markdown) {
    const start = markdown.search(/^## /m);
    const blocks = [];
    let isOpen = false;
    for (const line of (start < 0 ? "" : markdown.slice(start)).split(/\r?\n/)) {
      const [, marker, text] = /^(#{2,3} |- )?(.*)$/.exec(line.trim());
      if (!text) {
        isOpen = false;
      } else if (marker) {
        const tag = { "## ": "h3", "### ": "h4", "- ": "li" }[marker];
        blocks.push({ tag, text });
        isOpen = tag === "li";
      } else if (isOpen) {
        blocks[blocks.length - 1].text += ` ${text}`;
      } else {
        blocks.push({ tag: "p", text });
        isOpen = true;
      }
    }

    const nodes = [];
    blocks.forEach(({ tag, text }) => {
      const element = createElement(tag, {}, ...parseInline(text));
      const last = nodes[nodes.length - 1];
      if (tag !== "li") nodes.push(element);
      else if (last?.tagName === "UL") last.append(element);
      else nodes.push(createElement("ul", {}, element));
    });
    return nodes;
  }

  async function open() {
    byId("changelog-drawer").showModal();
    if (isLoaded) return;
    content.textContent = "Loading…";
    try {
      const response = await fetch(ui.config.changelogUrl);
      if (!response.ok) throw new Error(`Status ${response.status}`);
      content.replaceChildren(...parseChangelog(await response.text()));
      isLoaded = true;
    } catch (error) {
      console.error("Changelog:", error);
      content.textContent = "The changelog could not be loaded.";
    }
  }

  byId("changelog-open").addEventListener("click", open);
  byId("changelog-close").addEventListener("click", () =>
    byId("changelog-drawer").close(),
  );
})();
