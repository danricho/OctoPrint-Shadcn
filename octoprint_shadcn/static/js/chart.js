/* Temperature history as an SVG line chart with a touch readout. */
(function () {
  "use strict";

  const ui = window.shadcnUi;
  const container = ui.byId("temperature-chart");
  const namespace = "http://www.w3.org/2000/svg";
  const height = 192;
  const margin = { top: 8, right: 8, bottom: 20, left: 32 };
  const maxPoints = 240;

  const readout = ui.createElement("div", { class: "chart-readout" });
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Temperature history. Current values are listed above.");
  container.append(readout, svg);

  let layout = null;
  let touchedTime = null;

  function draw(tag, attributes, text) {
    const element = document.createElementNS(namespace, tag);
    Object.entries(attributes).forEach(([key, value]) =>
      element.setAttribute(key, value),
    );
    if (text !== undefined) element.textContent = text;
    svg.append(element);
  }

  // Builds an SVG path, leaving gaps where a reading is missing.
  function buildPath(points, getValue, scaleX, scaleY) {
    let path = "";
    let isDrawing = false;
    points.forEach((point) => {
      const value = getValue(point);
      if (value === null || value === undefined) {
        isDrawing = false;
        return;
      }
      const x = scaleX(point.time).toFixed(1);
      path += `${isDrawing ? "L" : "M"}${x},${scaleY(value).toFixed(1)}`;
      isDrawing = true;
    });
    return path;
  }

  function renderReadout(point, heaters) {
    const age = Math.round((layout.end - point.time) / 60);
    const items = heaters.map((heater) => {
      const key = ui.createElement("i", { class: "series-key" });
      key.style.background = heater.color;
      const value = point[heater.key]?.actual;
      const text = value === null || value === undefined ? "–" : `${value.toFixed(0)}°`;
      return ui.createElement(
        "span",
        {},
        key,
        ui.createElement("strong", {}, text),
        heater.label,
      );
    });
    const when = age < 1 ? "now" : `${age} min ago`;
    readout.replaceChildren(...items, ui.createElement("span", { class: "muted" }, when));
  }

  function render(history, heaters, windowMinutes) {
    const width = container.clientWidth;
    if (!width || !history.length) return;

    const step = Math.ceil(history.length / maxPoints);
    // Thin out from the newest end so the latest reading is always drawn.
    const points = history.filter(
      (point, index) => (history.length - 1 - index) % step === 0,
    );
    const end = points[points.length - 1].time;
    const start = end - windowMinutes * 60;
    const peak = Math.max(
      50,
      ...points.flatMap((point) =>
        heaters.flatMap(({ key }) => [point[key]?.actual || 0, point[key]?.target || 0]),
      ),
    );
    const top = Math.ceil((peak * 1.05) / 50) * 50;
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const scaleX = (time) => margin.left + ((time - start) / (end - start)) * plotWidth;
    const scaleY = (value) => margin.top + (1 - value / top) * plotHeight;
    layout = { start, end, plotWidth, points, heaters };

    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const tickStep = top <= 150 ? 50 : 100;
    for (let value = 0; value <= top; value += tickStep) {
      const y = scaleY(value);
      draw("line", {
        class: "grid-line",
        x1: margin.left,
        x2: width - margin.right,
        y1: y,
        y2: y,
      });
      draw("text", { x: margin.left - 6, y: y + 4, "text-anchor": "end" }, value);
    }
    draw("text", { x: margin.left, y: height - 4 }, `−${windowMinutes} min`);
    draw("text", { x: width - margin.right, y: height - 4, "text-anchor": "end" }, "now");

    heaters.forEach(({ key, color }) => {
      const target = buildPath(points, (p) => p[key]?.target || null, scaleX, scaleY);
      const actual = buildPath(points, (p) => p[key]?.actual, scaleX, scaleY);
      draw("path", { class: "series target", d: target, style: `stroke:${color}` });
      draw("path", { class: "series", d: actual, style: `stroke:${color}` });
    });

    let shown = points[points.length - 1];
    if (touchedTime !== null) {
      shown = points.reduce((best, point) =>
        Math.abs(point.time - touchedTime) < Math.abs(best.time - touchedTime)
          ? point
          : best,
      );
      const x = scaleX(shown.time);
      draw("line", {
        class: "crosshair",
        x1: x,
        x2: x,
        y1: margin.top,
        y2: margin.top + plotHeight,
      });
    }
    renderReadout(shown, heaters);
  }

  let lastArguments = null;
  function update(...renderArguments) {
    lastArguments = renderArguments;
    render(...renderArguments);
  }

  function handlePointer(event) {
    if (!layout) return;
    const x = event.clientX - svg.getBoundingClientRect().left - margin.left;
    const share = Math.min(1, Math.max(0, x / layout.plotWidth));
    touchedTime = layout.start + share * (layout.end - layout.start);
    render(...lastArguments);
  }

  function clearPointer() {
    touchedTime = null;
    if (lastArguments) render(...lastArguments);
  }

  svg.addEventListener("pointerdown", handlePointer);
  svg.addEventListener("pointermove", handlePointer);
  ["pointerup", "pointerleave", "pointercancel"].forEach((name) =>
    svg.addEventListener(name, clearPointer),
  );
  window.addEventListener("resize", () => {
    if (lastArguments) render(...lastArguments);
  });

  ui.chart = { update };
})();
