// Charts for Nami articles, drawn in the house style of the pictures the
// articles already use (reads/img/allowance-spread.jpg): a pale lavender
// card, a navy title, a softer subtitle and periwinkle bars with rounded
// ends. Drawn on a canvas in the browser and saved as a JPEG, so the app and
// the site show it as an ordinary picture with a caption.
//
// A chart is written in an article as a ```chart block:
//
//   ```chart
//   type: bars            bars, columns, line or split
//   title: £12,570 a year, shared out
//   subtitle: 2026 to 2027 Personal Allowance
//   caption: The same allowance shared across monthly, four-weekly and weekly pay
//   unit: £               optional, £ or %
//   Paid monthly | 1047.50 | £1,047.50 each pay
//   Paid weekly | 241.73
//   ```
//
// Used by the Writer's desk (reads/write/) and the article editor, which
// turn every chart block into a picture before an article is saved.
// The server reads the same format (Clarity-Finance-Swift
// supabase/functions/_shared/article_draft.ts); keep the two in step.
(function () {
  "use strict";

  const W = 1200;
  const PAD = 64;
  const FONT = '"Inter", "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
  const C = {
    bgTop: "#F4F5FB",
    bgBottom: "#E8EAF5",
    title: "#1F2A55",
    subtitle: "#5B66A3",
    label: "#26305E",
    value: "#3D4A8A",
    barTop: "#8189C4",
    barBottom: "#5E69A7",
    barSoftTop: "#B6BCE0",
    barSoftBottom: "#9AA2D2",
    grid: "rgba(38, 48, 94, 0.10)",
    shades: ["#2F3A73", "#4C5899", "#6E79B5", "#949DCB", "#B9C0E0", "#D6DAEE", "#A3AAD6", "#5E69A7"],
  };
  const TYPES = { bar: "bars", bars: "bars", column: "columns", columns: "columns", line: "line", split: "split", stack: "split", stacked: "split", parts: "split" };

  // ---------- reading a block ----------

  function number(text) {
    const t = String(text || "").replace(/[£$€%,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
    return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
  }

  function shown(value, unit) {
    const whole = Number.isInteger(value);
    const n = Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
    const sign = value < 0 ? "−" : "";
    if (unit === "£") return sign + "£" + n;
    if (unit === "%") return sign + n + "%";
    return sign + n + (unit ? " " + unit : "");
  }

  // The body of one ```chart block into { type, title, subtitle, caption,
  // unit, rows }, or null when it can't be drawn.
  function read(body) {
    const chart = { type: "", title: "", subtitle: "", caption: "", unit: "", rows: [] };
    let rowSeen = false;
    for (const raw of String(body || "").split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.includes("|")) {
        const cells = line.split("|").map((c) => c.trim());
        if (cells[0] === "" && cells.length > 2) cells.shift();
        if (cells[cells.length - 1] === "" && cells.length > 2) cells.pop();
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
        const value = number(cells[1]);
        if (value === null) {
          if (!rowSeen && !/\d/.test(cells[1] || "")) { rowSeen = true; continue; }
          return null;
        }
        rowSeen = true;
        chart.rows.push({ label: cells[0].slice(0, 60), value, shown: (cells[2] || "").slice(0, 30) });
        continue;
      }
      const m = /^([A-Za-z ]+):\s*(.*)$/.exec(line);
      if (!m) return null;
      const key = m[1].trim().toLowerCase();
      const value = m[2].trim();
      if (key === "type") chart.type = TYPES[value.toLowerCase()] || "";
      else if (key === "title") chart.title = value.slice(0, 70);
      else if (key === "subtitle") chart.subtitle = value.slice(0, 90);
      else if (key === "caption" || key === "description" || key === "alt") chart.caption = value.slice(0, 140);
      else if (key === "unit") chart.unit = value.slice(0, 8);
    }
    if (!chart.unit) chart.unit = /£/.test(body) ? "£" : /%/.test(body) ? "%" : "";
    for (const r of chart.rows) if (!r.shown) r.shown = shown(r.value, chart.unit);
    if (!chart.type || !chart.title || !chart.caption || chart.rows.length < 2 || chart.rows.length > 12) return null;
    return chart;
  }

  const BLOCK = /```chart[^\n]*\n([\s\S]*?)```/g;

  // Every chart block in a piece of Markdown, in order: { whole, chart }.
  function blocks(markdown) {
    const out = [];
    const re = new RegExp(BLOCK.source, "g");
    let m;
    while ((m = re.exec(String(markdown || "")))) out.push({ whole: m[0], chart: read(m[1]) });
    return out;
  }

  // ---------- drawing ----------

  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all([
      document.fonts.load("700 40px Inter"),
      document.fonts.load("600 24px Inter"),
      document.fonts.load("400 24px Inter"),
    ]).catch(() => {});
  }

  function roundRect(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function bar(g, x, y, w, h, soft) {
    if (w <= 0 || h <= 0) return;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, soft ? C.barSoftTop : C.barTop);
    grad.addColorStop(1, soft ? C.barSoftBottom : C.barBottom);
    g.fillStyle = grad;
    roundRect(g, x, y, w, h, Math.min(10, h / 3, w / 2));
    g.fill();
  }

  function text(g, value, x, y, size, weight, colour, align) {
    g.font = weight + " " + size + "px " + FONT;
    g.fillStyle = colour;
    g.textAlign = align || "left";
    g.textBaseline = "alphabetic";
    g.fillText(value, x, y);
  }

  // Shrinks a line until it fits.
  function fit(g, value, max, size, weight) {
    let s = size;
    g.font = weight + " " + s + "px " + FONT;
    while (s > 14 && g.measureText(value).width > max) {
      s -= 1;
      g.font = weight + " " + s + "px " + FONT;
    }
    return s;
  }

  function ellipsis(g, value, max) {
    if (g.measureText(value).width <= max) return value;
    let v = value;
    while (v.length > 1 && g.measureText(v + "…").width > max) v = v.slice(0, -1);
    return v.trimEnd() + "…";
  }

  function header(g, chart) {
    const t = fit(g, chart.title, W - PAD * 2, 40, 700);
    text(g, chart.title, PAD, PAD + 34, t, 700, C.title);
    if (chart.subtitle) {
      const s = fit(g, chart.subtitle, W - PAD * 2, 24, 400);
      text(g, chart.subtitle, PAD, PAD + 80, s, 400, C.subtitle);
      return PAD + 128;
    }
    return PAD + 82;
  }

  function canvasFor(height) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = height;
    const g = c.getContext("2d");
    const bg = g.createLinearGradient(0, 0, W * 0.3, height);
    bg.addColorStop(0, C.bgTop);
    bg.addColorStop(1, C.bgBottom);
    g.fillStyle = bg;
    g.fillRect(0, 0, W, height);
    return { c, g };
  }

  function drawBars(chart) {
    const rowH = 104;
    const top0 = chart.subtitle ? PAD + 128 : PAD + 82;
    const height = Math.max(560, top0 + chart.rows.length * rowH + PAD - 16);
    const { c, g } = canvasFor(height);
    let y = header(g, chart);
    const max = Math.max(...chart.rows.map((r) => Math.abs(r.value)), 1);
    for (const r of chart.rows) {
      g.font = "600 24px " + FONT;
      const valueWidth = g.measureText(r.shown).width;
      g.font = "600 24px " + FONT;
      text(g, ellipsis(g, r.label, W - PAD * 2 - valueWidth - 24), PAD, y + 26, 24, 600, C.label);
      text(g, r.shown, W - PAD, y + 26, 24, 400, C.value, "right");
      const w = Math.max(10, ((W - PAD * 2) * Math.abs(r.value)) / max);
      bar(g, PAD, y + 42, w, 44, r.value < 0);
      y += rowH;
    }
    return c;
  }

  function drawColumns(chart) {
    const height = 660;
    const { c, g } = canvasFor(height);
    const top = header(g, chart) + 40;
    const bottom = height - PAD - 44;
    const n = chart.rows.length;
    const values = chart.rows.map((r) => r.value);
    const max = Math.max(...values, 0);
    const min = Math.min(...values, 0);
    const span = max - min || 1;
    const zero = bottom - ((0 - min) / span) * (bottom - top);
    const slot = (W - PAD * 2) / n;
    const colW = Math.min(120, slot * 0.62);
    g.strokeStyle = C.grid;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(PAD, zero);
    g.lineTo(W - PAD, zero);
    g.stroke();
    const valueSize = n > 8 ? 18 : 22;
    const labelSize = n > 8 ? 17 : 21;
    chart.rows.forEach((r, i) => {
      const cx = PAD + slot * i + slot / 2;
      const h = (Math.abs(r.value) / span) * (bottom - top);
      const y = r.value >= 0 ? zero - h : zero;
      bar(g, cx - colW / 2, y, colW, Math.max(h, 4), r.value < 0);
      g.font = "600 " + valueSize + "px " + FONT;
      text(g, ellipsis(g, r.shown, slot - 6), cx, r.value >= 0 ? y - 12 : y + h + valueSize + 8, valueSize, 600, C.value, "center");
      g.font = "400 " + labelSize + "px " + FONT;
      text(g, ellipsis(g, r.label, slot - 6), cx, height - PAD + 6, labelSize, 400, C.label, "center");
    });
    return c;
  }

  function drawLine(chart) {
    const height = 660;
    const { c, g } = canvasFor(height);
    const top = header(g, chart) + 44;
    const bottom = height - PAD - 48;
    const left = PAD + 8;
    const right = W - PAD - 8;
    const values = chart.rows.map((r) => r.value);
    let max = Math.max(...values);
    let min = Math.min(...values, 0);
    if (max === min) max = min + 1;
    const x = (i) => left + ((right - left) * i) / Math.max(1, chart.rows.length - 1);
    const y = (v) => bottom - ((v - min) / (max - min)) * (bottom - top);
    // light guide lines
    g.strokeStyle = C.grid;
    g.lineWidth = 2;
    for (let k = 0; k <= 3; k++) {
      const gy = top + ((bottom - top) * k) / 3;
      g.beginPath();
      g.moveTo(PAD, gy);
      g.lineTo(W - PAD, gy);
      g.stroke();
    }
    // area
    const area = g.createLinearGradient(0, top, 0, bottom);
    area.addColorStop(0, "rgba(94, 105, 167, 0.28)");
    area.addColorStop(1, "rgba(94, 105, 167, 0.02)");
    g.fillStyle = area;
    g.beginPath();
    g.moveTo(x(0), y(min));
    chart.rows.forEach((r, i) => g.lineTo(x(i), y(r.value)));
    g.lineTo(x(chart.rows.length - 1), y(min));
    g.closePath();
    g.fill();
    // line
    g.strokeStyle = C.barBottom;
    g.lineWidth = 5;
    g.lineJoin = "round";
    g.lineCap = "round";
    g.beginPath();
    chart.rows.forEach((r, i) => (i ? g.lineTo(x(i), y(r.value)) : g.moveTo(x(i), y(r.value))));
    g.stroke();
    // points, and the values worth reading: first, last and the highest
    let hi = 0;
    values.forEach((v, i) => { if (v > values[hi]) hi = i; });
    const named = new Set([0, chart.rows.length - 1, hi]);
    const every = Math.ceil(chart.rows.length / 7);
    chart.rows.forEach((r, i) => {
      g.fillStyle = "#FFFFFF";
      g.beginPath();
      g.arc(x(i), y(r.value), 8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = C.barBottom;
      g.beginPath();
      g.arc(x(i), y(r.value), 5, 0, Math.PI * 2);
      g.fill();
      const align = i === 0 ? "left" : i === chart.rows.length - 1 ? "right" : "center";
      const dx = i === 0 ? -8 : i === chart.rows.length - 1 ? 8 : 0;
      if (named.has(i)) text(g, r.shown, x(i) + dx, y(r.value) - 18, 22, 600, C.value, align);
      if (i % every === 0 || i === chart.rows.length - 1) {
        g.font = "400 20px " + FONT;
        text(g, ellipsis(g, r.label, ((right - left) / chart.rows.length) * every - 6), x(i) + dx, height - PAD + 4, 20, 400, C.label, align);
      }
    });
    return c;
  }

  function drawSplit(chart) {
    const rows = chart.rows.filter((r) => r.value > 0);
    const legendH = 54;
    const top0 = chart.subtitle ? PAD + 128 : PAD + 82;
    const height = Math.max(520, top0 + 64 + 40 + rows.length * legendH + PAD - 10);
    const { c, g } = canvasFor(height);
    let y = header(g, chart);
    const total = rows.reduce((s, r) => s + r.value, 0) || 1;
    // the whole, in one bar
    let x = PAD;
    const full = W - PAD * 2;
    g.save();
    roundRect(g, PAD, y, full, 64, 14);
    g.clip();
    rows.forEach((r, i) => {
      const w = (full * r.value) / total;
      g.fillStyle = C.shades[i % C.shades.length];
      g.fillRect(x, y, w + 1, 64);
      if (i) {
        g.fillStyle = "rgba(255,255,255,0.85)";
        g.fillRect(x - 1.5, y, 3, 64);
      }
      x += w;
    });
    g.restore();
    y += 64 + 48;
    // the parts
    rows.forEach((r, i) => {
      g.fillStyle = C.shades[i % C.shades.length];
      roundRect(g, PAD, y - 22, 26, 26, 7);
      g.fill();
      const pct = Math.round((r.value / total) * 100) + "%";
      g.font = "600 24px " + FONT;
      const right = r.shown + "  \u00B7  " + pct;
      const rw = g.measureText(right).width;
      text(g, ellipsis(g, r.label, full - rw - 70), PAD + 42, y, 24, 600, C.label);
      text(g, r.shown, W - PAD - g.measureText("  \u00B7  " + pct).width, y, 24, 400, C.value, "right");
      text(g, "  \u00B7  " + pct, W - PAD, y, 24, 400, C.subtitle, "right");
      y += legendH;
    });
    return c;
  }

  // A chart onto a canvas, after the fonts have loaded.
  async function draw(chart) {
    await fontsReady();
    if (chart.type === "columns") return drawColumns(chart);
    if (chart.type === "line") return drawLine(chart);
    if (chart.type === "split") return drawSplit(chart);
    return drawBars(chart);
  }

  function jpeg(canvas, quality) {
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the chart."))), "image/jpeg", quality || 0.9)
    );
  }

  // The Markdown picture line a chart becomes.
  function pictureLine(chart, url) {
    return "![" + String(chart.caption).replace(/[\[\]]/g, "") + "](" + url + ")";
  }

  window.NamiCharts = { read, blocks, draw, jpeg, pictureLine, shown, WIDTH: W };
})();
