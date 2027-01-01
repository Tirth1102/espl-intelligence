const el = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const number = (value, digits = 1) => value == null ? "—" : new Intl.NumberFormat("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
const fy = year => `FY ${year}–${String(year + 1).slice(-2)}`;
const fmtMonth = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
const monthName = key => fmtMonth.format(new Date(`${key}-01T00:00:00Z`));
const sources = ["Grid", "Green", "DG"];
const sourceColors = ["--grid-line", "--green-line", "--diesel-line"];
const older = ["#617791", "#608477", "#93794F"];
const routes = { overview: "Overview", trends: "Power trends", plants: "Plant comparison", summary: "Executive summary" };
const icons = {
  overview: "M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z",
  trends: "M4 4v16h16M7 15l4-4 3 2 5-6m-3 0h3v3",
  bar: "M4 20h16M6 17v-5m6 5V8m6 9V4",
  plants: "M3 21h18M5 21V9l6 3V7l6 4V3h3v18M8 16h1m4 0h1m3 0h1",
  summary: "M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6",
  cost: "M3 5h16v14H3zM14 10h7v5h-7z",
  bolt: "M13 2 4 14h7l-1 8 10-12h-7z",
  steam: "M5 21h14M7 17c3-3-3-4 0-8m5 8c4-3-4-5 0-12m5 12c3-3-3-4 0-8",
  rate: "M4 18a9 9 0 1 1 16 0zm8-3 4-5",
  upload: "M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4",
  logout: "M11 4H4v16h7m1-8h8m-3-3 3 3-3 3",
  menu: "M4 6h16M4 12h16M4 18h16",
  calendar: "M4 6h16v15H4zM8 3v6m8-6v6M4 11h16",
  alert: "M12 3 2 21h20zM12 9v5m0 3v.2",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm0-11v6m0-10v.2",
  close: "m6 6 12 12M18 6 6 18",
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${icons[name]}"/></svg>`;
const metrics = {
  volume: { label: "Monthly power consumption", unit: "Lakh kWh", tab: "Consumption" },
  cost: { label: "Monthly power cost", unit: "₹ lakh", tab: "Cost" },
  rate: { label: "Monthly power rate", unit: "₹/kWh", tab: "Rate" },
};
const state = { signedIn: false, source: null, a: null, file: null, pending: null, busy: false, limit: 4_000_000, metric: "volume", chartView: "line", mix: "year", focus: {} };
let charts, timer;
const mobileNav = matchMedia("(max-width: 760px)");
const limitText = () => `${state.limit / 1_000_000} MB`;
const currentPage = () => Object.hasOwn(routes, location.hash.slice(1)) ? location.hash.slice(1) : "overview";

async function request(path, { payload, file, scope } = {}) {
  if (scope) path += `?${new URLSearchParams(scope)}`;
  const options = { cache: "no-store" };
  if (payload || file) {
    options.method = "POST";
    options.headers = { "X-Utilities-Request": "1", "Content-Type": file ? "application/octet-stream" : "application/json" };
    if (file) options.headers["X-Workbook-Name"] = encodeURIComponent(file.name);
    options.body = file ?? JSON.stringify(payload);
  }
  const response = await fetch(path, options);
  if (!response.ok) {
    const issue = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== "/api/login") setSession(false, "Your session ended. Sign in to continue.");
    throw new Error(issue.error ?? "The request could not be completed.");
  }
  return response;
}

function setSession(signedIn, message = "") {
  Object.assign(state, { signedIn, a: null, source: null, file: null, pending: null, busy: false, metric: "volume", chartView: "line", mix: "year", focus: {} });
  clearTimeout(timer);
  el("toast").hidden = true;
  el("toast").textContent = "";
  el("initial").hidden = true;
  el("login").hidden = signedIn;
  el("workspace").hidden = !signedIn;
  el("login-message").textContent = message;
  el("password").value = "";
  el("workbook-input").value = "";
  setNavigation(false);
  el("dashboard-status").textContent = "";
  if (el("upload-dialog").open) el("upload-dialog").close();
  if (signedIn) {
    history.replaceState(null, "", location.pathname);
    render();
  } else {
    charts?.disconnect();
    el("main").replaceChildren();
    document.title = "Sign in | Envolta SheetPulse";
    el("user-id").value = "";
    el("user-id").focus({ preventScroll: true });
  }
}

function toast(message, error = false) {
  const target = el("toast");
  target.textContent = message;
  target.classList.toggle("error", error);
  target.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => target.hidden = true, 4500);
}

function selector(id, label, options, value) {
  return `<label for="${id}">${label}<select id="${id}" aria-label="${label}" ${state.busy ? "disabled" : ""}>${options.map(([key, title]) =>
    `<option value="${esc(key)}" ${String(key) === String(value ?? "") ? "selected" : ""}>${esc(title)}</option>`).join("")}</select></label>`;
}

function filters(a) {
  const yearOptions = a.years.map(y => [y, fy(y)]);
  return `<section class="filters" aria-label="Dashboard filters" aria-busy="${state.busy}">
    ${currentPage() === "plants" ? "" : selector("plant", "Plant", ["Total", ...a.plants].map(plant => [plant, plant]), a.site)}
    ${selector("year", "Fiscal year", yearOptions, a.year)}
    ${currentPage() === "overview" || currentPage() === "trends" ? selector("compare", "Compare with", [["", "None"], ...yearOptions.filter(([y]) => y < a.year)], a.compareYear) : ""}
    <small class="coverage ${a.coverage.complete ? "" : "incomplete"}">${icon(a.coverage.complete ? "calendar" : "alert")}
      <span>${esc(a.period)} · ${a.coverage.complete ? `${a.coverage.months} of 12 months reported` : `${a.coverage.records} of ${a.coverage.expected} expected records · partial totals`}</span></small>
  </section>`;
}

function overviewHero() {
  return '<section class="hero"><div><h1>Utilities overview</h1><p>Excel-to-Dashboard Studio</p></div></section>';
}

function cardMetrics(a) {
  const t = a.totals;
  const items = [
    ["Total Utility Cost", t.spend, "₹ lakh", a.delta.spend, "cost"],
    ["Total Power Consumption", t.power.cost === null ? null : t.power.volume / 10, "GWh", a.delta.powerVolume, "bolt"],
    ["Total Steam Consumption", t.steam.cost === null ? null : t.steam.volume, "tonnes", a.delta.steamVolume, "steam"],
    ["Power Rate", t.power.rate, "₹/kWh", a.delta.power, "rate"],
  ];
  return `<section class="kpis" aria-label="Key performance indicators">${items.map(([title, value, unit, delta, glyph]) => {
    const tone = glyph === "cost" || glyph === "rate" ? (delta > 0 ? "rising" : delta < 0 ? "falling" : "") : "";
    return `<article class="panel kpi"><div class="kpi-head"><span class="metric-icon">${icon(glyph)}</span><h2>${title}</h2></div>
    <p class="metric-value"><span>${number(value, glyph === "steam" ? 0 : 2)}</span> <small>${unit}</small></p>
    <p class="delta">${delta === null ? "Prior-year comparison unavailable" : `<strong class="${tone}">${delta > 0 ? "+" : ""}${number(delta)}%</strong> vs same months last year`}</p></article>`;
  }).join("")}</section>`;
}

function sourceLegend(metric) {
  return sources.map((name, i) => `<button class="legend-key" type="button" data-source="${name}" data-source-metric="${metric}"
    aria-pressed="${state.focus[metric] === name}" data-dimmed="${Boolean(state.focus[metric] && state.focus[metric] !== name)}"
    title="Focus on ${name}. Select again to show all sources."><i class="swatch source-${i}" aria-hidden="true"></i>${name}</button>`).join("");
}

function chartViewControl() {
  return `<div class="segments chart-view" role="group" aria-label="Chart view">
    <button type="button" data-chart-view="line" aria-pressed="${state.chartView === "line"}">${icon("trends")}Line</button>
    <button type="button" data-chart-view="bar" aria-pressed="${state.chartView === "bar"}">${icon("bar")}Bar</button>
  </div>`;
}

function trendPanel(metric, interactive = false) {
  const { a } = state;
  const { label, unit } = metrics[metric];
  const view = state.chartView;
  return `<section class="panel chart-panel"><div class="section-head"><div><h2>${label}</h2><p>${unit} by source · Green uses the workbook’s Solar columns</p></div>
  ${interactive ? `<div class="chart-controls"><div class="segments" role="group" aria-label="Chart metric">${Object.entries(metrics).map(([key, item]) =>
    `<button data-metric="${key}" type="button" aria-pressed="${key === metric}">${item.tab}</button>`).join("")}</div>${chartViewControl()}</div>` : ""}</div>
  <div class="legend">${sourceLegend(metric)}${a.compareYear ? `<span class="legend-key"><i class="swatch prior ${view === "bar" ? "prior-bar" : ""}" aria-hidden="true"></i>${fy(a.compareYear)} comparison</span>` : ""}</div>
  <div class="chart-area"><canvas data-chart="${metric}" data-view="${view}" tabindex="0" role="img" aria-label="${label}, ${view} chart. Use arrow keys to inspect values by month."></canvas><div class="tooltip" role="status" hidden></div></div>
  </section>`;
}

function mixVolumes(a) {
  const point = a.points.find(p => p.month === state.mix);
  return point ? point.powerSources : a.powerSources;
}

function mixPanel(a) {
  const volumes = mixVolumes(a);
  const total = sources.reduce((sum, name) => sum + (volumes[name].volume ?? 0), 0);
  return `<section class="panel mix-panel"><div class="section-head"><div><h2>Power mix</h2><p>Consumption by source</p></div>
    ${selector("mix", "Period", [["year", a.fiscal], ...a.points.map(p => [p.month, monthName(p.month)])], state.mix)}</div>
    <div class="donut-chart"><canvas id="mix-chart" role="img" ${total > 0 ? 'tabindex="0" aria-label="Power consumption by source. Use left and right arrow keys to inspect slices."' : 'aria-label="Power consumption by source is unavailable."'}></canvas>
      <div aria-hidden="true"><strong id="mix-value">${total > 0 ? number(total) : "—"}</strong><small id="mix-label">Lakh kWh</small></div></div>
    <div class="mix-list">${sources.map((name, i) => `<button type="button" class="mix-item" data-mix-source="${i}" aria-pressed="false" ${volumes[name].volume > 0 ? "" : "disabled"}>
      <span class="legend-key"><i class="swatch mix-source-${i}" aria-hidden="true"></i>${name}</span>
      <strong>${number(volumes[name].volume, 2)}</strong><small>${total && volumes[name].volume !== null ? number(volumes[name].volume / total * 100) + "%" : "—"}</small></button>`).join("")}</div>
    <p id="mix-status" class="visually-hidden" role="status"></p>
    ${!total ? '<p class="muted">No positive power consumption for this period.</p>' : ""}</section>`;
}

function table(headers, rows, label) {
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(label)}"><table><thead><tr>${headers.map(h => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>
    ${rows.map(row => `<tr><th scope="row">${esc(row[0])}</th>${row.slice(1).map(value => `<td>${esc(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function trendDetail(a) {
  return `<details class="panel detail"><summary>Monthly source values</summary>
    ${Object.entries(metrics).map(([key, metric]) => `<h3>${metric.label} (${metric.unit})</h3>${table(["Month", ...sources, ...(a.compareYear ? sources.map(s => s + " · " + fy(a.compareYear)) : [])],
    a.points.map(p => [monthName(p.month), ...sources.map(s => number(p.powerSources[s][key], 2)), ...(a.compareYear ? sources.map(s => number(p.compareSources[s][key], 2)) : [])]), metric.label)}`).join("")}</details>`;
}

function plantsPage(a) {
  return `<section class="panel"><div class="section-head"><div><h2>Utility metrics by plant</h2>
    <p>${a.plants.length} ${a.plants.length === 1 ? "plant" : "plants"}</p></div></div>${table(["Plant", "Power cost (₹ lakh)", "Steam cost (₹ lakh)", "Power (GWh)", "Steam (tonnes)", "Power rate (₹/kWh)"],
    a.sites.map(p => [p.name, number(p.power.cost, 2), number(p.steam.cost, 2), number(p.power.cost === null ? null : p.power.volume / 10, 2),
      number(p.steam.cost === null ? null : p.steam.volume, 2), number(p.power.rate, 2)]), "Plant operating metrics")}</section>`;
}

function summaryPage(a) {
  const levels = [["critical", "Critical"], ["warning", "Warning"], ["info", "Review"]];
  const findings = levels.flatMap(([key, label]) => a.findings.filter(f => f.level === key).map(f =>
    `<article class="finding ${key}"><span class="severity">${icon(key === "info" ? "info" : "alert")}${label}</span>
      <div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></div></article>`)).join("");
  return `<section class="panel"><h2>Findings and actions</h2><div class="findings">${findings || "<p>No exceptions available for this selection.</p>"}</div></section>
    ${a.warnings.length ? `<section class="panel notes"><h2>Workbook validation notes</h2><ul>${a.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul></section>` : ""}`;
}

function render() {
  if (!state.signedIn) return;
  const page = currentPage(), a = state.a;
  document.title = `${routes[page]} | Envolta SheetPulse`;
  el("breadcrumb").textContent = routes[page];
  for (const link of el("navigation").querySelectorAll("a")) {
    if (link.hash === `#${page}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (!a) {
    const heading = page === "overview" ? overviewHero() : `<div class="page-heading"><h1>${routes[page]}</h1></div>`;
    el("main").innerHTML = `${heading}<section class="panel empty"><span class="metric-icon">${icon("upload")}</span><h2>Upload a workbook to begin</h2>
      <p>Select a Power and Steam Excel workbook to see your plant dashboard.</p>
      <div class="empty-actions"><button type="button" class="primary" data-action="upload">Upload Excel</button><button type="button" class="secondary" data-action="template">Download template</button></div></section>`;
    charts?.disconnect();
    return;
  }
  const heading = page === "overview" ? overviewHero() :
    `<div class="page-heading"><h1>${routes[page]}</h1>${page === "trends" ? chartViewControl() : ""}</div>`;
  const content = {
    overview: () => `${cardMetrics(a)}<div class="overview-grid">${trendPanel(state.metric, true)}${mixPanel(a)}</div>`,
    trends: () => `${Object.keys(metrics).map(key => trendPanel(key)).join("")}${trendDetail(a)}`,
    plants: () => plantsPage(a),
    summary: () => summaryPage(a),
  }[page]();
  el("main").innerHTML = `${heading}${filters(a)}${content}<footer>Workbook: ${esc(state.source.name)} · ${state.source.records} monthly plant-utility records</footer>`;
  drawCharts();
}

function context(canvas) {
  const width = canvas.clientWidth, height = canvas.clientHeight, scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  return { ctx, width, height };
}

function plot(canvas, rows, active) {
  const { ctx, width, height } = context(canvas);
  const points = state.a.points;
  const bars = canvas.dataset.view === "bar";
  const right = width - 20, top = 13, bottom = height - 28;
  const max = Math.max(0, ...rows.flatMap(r => r.values.filter(v => v != null)));
  const base = 10 ** Math.floor(Math.log10(max / 4 || 1));
  const step = [1, 2, 2.5, 5, 10].find(n => n * base >= max / 4) * base;
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = i * step;
    if (value >= 10000) return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
    if (value && value < .001) return value.toExponential(1);
    return value === 0 ? "0" : number(value, step >= 4 ? 0 : step >= .5 ? 1 : step >= .05 ? 2 : 3);
  });
  ctx.font = '12px Inter, "Segoe UI", sans-serif';
  ctx.fillStyle = "#4B6069";
  const left = Math.max(32, ...ticks.map(tick => ctx.measureText(tick).width + 10));
  const slot = (right - left) / points.length;
  const x = i => bars ? left + (i + .5) * slot :
    left + (right - left) * (points.length === 1 ? .5 : i / (points.length - 1));
  const y = value => bottom - (bottom - top) * value / (step * 4);
  for (let i = 0; i <= 4; i++) {
    const py = y(i * step);
    ctx.beginPath();
    ctx.strokeStyle = i ? "#E0E8E7" : "#ABBDBE";
    ctx.moveTo(left, py);
    ctx.lineTo(right, py);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(ticks[i], left - 7, py + 4);
  }
  ctx.textAlign = "center";
  const stride = Math.max(1, Math.ceil((points.length - (bars ? 0 : 1)) * 34 / (right - left)));
  for (const [index, p] of points.entries()) if (index % stride === 0) ctx.fillText(p.label, x(index), height - 8);
  if (active >= 0) {
    if (bars) {
      ctx.fillStyle = "#275C9112";
      ctx.fillRect(x(active) - slot / 2, top, slot, bottom - top);
    } else {
      ctx.beginPath();
      ctx.strokeStyle = "#A5B6BD";
      ctx.moveTo(x(active), top);
      ctx.lineTo(x(active), bottom);
      ctx.stroke();
    }
  }
  if (bars) drawBars(ctx, rows, points.length, x, y, bottom, slot);
  else drawLines(ctx, rows, x, y, active);
  const indexAt = px => bars ? Math.floor((px - left) / slot) : Math.round((px - left) / (right - left) * (points.length - 1));
  return { x, indexAt };
}

function shade(hex, amount) {
  const value = Number.parseInt(hex.slice(1), 16);
  const target = amount < 0 ? 0 : 255;
  const strength = Math.abs(amount);
  const color = [16, 8, 0].map(shift => {
    const channel = (value >> shift) & 255;
    return Math.round(channel + (target - channel) * strength);
  });
  return `rgb(${color.join(",")})`;
}

function drawFace(ctx, color, points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fill();
}

function drawBars(ctx, rows, months, x, y, bottom, slot) {
  const ordered = sources.flatMap(name => [false, true].flatMap(prior => rows.filter(row => row.name === name && row.prior === prior)));
  if (!ordered.length) return;
  const band = Math.min(slot * .8, ordered.length * 24);
  const lane = band / ordered.length;
  const gap = Math.min(7, lane * .24);
  const width = lane - gap;
  for (let month = 0; month < months; month++) {
    ordered.forEach((row, i) => {
      const value = row.values[month];
      if (value == null || value === 0) return;
      const left = x(month) - band / 2 + i * lane + gap * .15;
      const top = y(value);
      const height = bottom - top;
      // Reserve depth inside each lane. The back edge of the lid stays on the value axis.
      const depth = Math.min(gap * .75, width * .34, height * .32);
      const drop = depth * .65;
      const right = left + width;
      const faceTop = top + drop;
      const faceHeight = bottom - faceTop;
      const color = row.prior ? shade(row.color, .76) : row.color;
      drawFace(ctx, shade(row.color, row.prior ? .5 : -.29), [
        [right, faceTop], [right + depth, top], [right + depth, bottom - drop], [right, bottom],
      ]);
      drawFace(ctx, shade(row.color, row.prior ? .88 : .3), [
        [left, faceTop], [left + depth, top], [right + depth, top], [right, faceTop],
      ]);
      ctx.fillStyle = color;
      ctx.fillRect(left, faceTop, width, faceHeight);
      if (row.prior) {
        const outline = Math.min(.9, width / 3, faceHeight / 2);
        ctx.strokeStyle = row.color;
        ctx.lineWidth = outline;
        ctx.strokeRect(left + outline / 2, faceTop + outline / 2, width - outline, faceHeight - outline);
      }
    });
  }
}

function drawLines(ctx, rows, x, y, active) {
  for (const line of rows) {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = line.prior ? 1.8 : 2.6;
    ctx.setLineDash(line.prior ? line.dash : []);
    ctx.beginPath();
    let connected = false;
    line.values.forEach((value, i) => {
      if (value == null) { connected = false; return; }
      if (connected) ctx.lineTo(x(i), y(value));
      else ctx.moveTo(x(i), y(value));
      connected = true;
    });
    ctx.stroke();
    ctx.setLineDash([]);
    line.values.forEach((value, i) => {
      if (value == null || (line.prior && i !== active && line.values[i - 1] != null && line.values[i + 1] != null)) return;
      ctx.beginPath();
      ctx.arc(x(i), y(value), i === active ? 3.7 : 2.7, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.stroke();
    });
  }
}

function donutSlices(values, palette, total) {
  let angle = -Math.PI / 2;
  const count = values.filter(Boolean).length;
  return total ? values.flatMap((value, i) => {
    if (!value) return [];
    const sweep = value / total * Math.PI * 2;
    const gap = count > 1 ? Math.min(.023, sweep / 5) : 0;
    const slice = { index: i, start: angle + gap, end: angle + sweep - gap, color: palette[i] };
    angle += sweep;
    return [slice];
  }) : [{ index: -1, start: angle, end: angle + Math.PI * 2, color: "#E4EBE9" }];
}

function drawDonut(canvas, slices, active) {
  const { ctx, width, height } = context(canvas);
  const cx = width / 2, cy = height / 2 - 4;
  const outer = Math.min(width, height) / 2 - 10;
  const inner = outer - 27, tilt = .87, depth = 9;
  const slicePath = (slice, y) => {
    ctx.beginPath();
    ctx.ellipse(cx, y, outer, outer * tilt, 0, slice.start, slice.end);
    ctx.lineTo(cx + inner * Math.cos(slice.end), y + inner * tilt * Math.sin(slice.end));
    ctx.ellipse(cx, y, inner, inner * tilt, 0, slice.end, slice.start, true);
    ctx.closePath();
  };
  const topY = slice => cy - (active !== null && active === slice.index ? 2 : 0);
  const muted = slice => active !== null && active !== slice.index;
  for (let layer = depth; layer > 0; layer--) {
    for (const slice of slices) {
      slicePath(slice, topY(slice) + layer);
      ctx.fillStyle = shade(slice.color, muted(slice) ? .32 : -.12 - layer / 110);
      ctx.fill();
    }
  }
  for (const slice of slices) {
    const y = topY(slice);
    const reflection = ctx.createLinearGradient(cx - outer, y - outer * tilt, cx + outer, y + outer * tilt);
    reflection.addColorStop(0, shade(slice.color, muted(slice) ? .62 : .24));
    reflection.addColorStop(1, shade(slice.color, muted(slice) ? .42 : 0));
    slicePath(slice, y);
    ctx.fillStyle = reflection;
    ctx.fill();
    if (slice.index > 0) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = muted(slice) ? "#ffffff55" : "#ffffff8c";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let x = cx - outer * 3; x < cx + outer; x += 6) {
        ctx.moveTo(x, y - outer);
        ctx.lineTo(x + (slice.index === 1 ? outer * 2 : 0), y + outer);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
  return (x, y) => {
    const horizontal = x - cx;
    let vertical = (y - cy) / tilt;
    let radius = Math.hypot(horizontal, vertical);
    if (radius > outer && vertical > 0) {
      vertical -= depth / tilt;
      radius = Math.hypot(horizontal, vertical);
    }
    if (radius < inner || radius > outer) return null;
    let angle = Math.atan2(vertical, horizontal);
    if (angle < -Math.PI / 2) angle += Math.PI * 2;
    return slices.find(slice => slice.index >= 0 && angle >= slice.start && angle <= slice.end)?.index ?? null;
  };
}

function connectDonut(canvas, volumes, palette) {
  const values = sources.map(name => volumes[name].volume || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  const slices = donutSlices(values, palette, total);
  const buttons = [...document.querySelectorAll("[data-mix-source]")];
  let selected = null, active = null, hit;
  canvas.redraw = () => { hit = drawDonut(canvas, slices, active); };
  const highlight = index => {
    if (active === index) return;
    active = index;
    canvas.redraw();
    const share = index === null ? null : `${number(values[index] / total * 100)}%`;
    el("mix-value").textContent = share ?? number(total || null);
    el("mix-label").textContent = index === null ? "Lakh kWh" : sources[index];
    el("mix-status").textContent = index === null ? "" : `${sources[index]}: ${number(values[index], 2)} lakh kWh, ${share} of total.`;
    buttons.forEach((button, i) => button.classList.toggle("is-highlighted", i === active));
  };
  const select = index => {
    selected = selected === index ? null : index;
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === selected)));
    highlight(selected);
  };
  if (!total) return;
  canvas.addEventListener("pointermove", event => highlight(hit?.(event.offsetX, event.offsetY) ?? selected));
  canvas.addEventListener("pointerleave", () => highlight(selected));
  canvas.addEventListener("click", event => {
    const index = hit?.(event.offsetX, event.offsetY);
    if (index != null) select(index);
  });
  canvas.addEventListener("focus", () => highlight(selected ?? slices[0].index));
  canvas.addEventListener("blur", () => highlight(selected));
  canvas.addEventListener("keydown", event => {
    if (event.key === "Escape") { select(null); return; }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const current = slices.findIndex(slice => slice.index === active);
    const next = current < 0 ? (delta > 0 ? 0 : slices.length - 1) : (current + delta + slices.length) % slices.length;
    highlight(slices[next].index);
  });
  buttons.forEach((button, index) => {
    if (button.disabled) return;
    button.addEventListener("pointerenter", () => highlight(index));
    button.addEventListener("pointerleave", () => {
      if (document.activeElement !== button) highlight(selected);
    });
    button.addEventListener("focus", () => highlight(index));
    button.addEventListener("blur", () => highlight(selected));
    button.addEventListener("click", () => select(index));
  });
}

function drawCharts() {
  charts?.disconnect();
  charts = new ResizeObserver(entries => entries.forEach(({ target }) => target.redraw()));
  const a = state.a;
  const tokens = getComputedStyle(document.documentElement);
  const palette = sourceColors.map(name => tokens.getPropertyValue(name).trim());
  const observed = [];
  document.querySelectorAll("canvas[data-chart]").forEach(canvas => {
    const metric = canvas.dataset.chart;
    const rows = [true, false].flatMap(prior => prior && !a.compareYear ? [] : sources.map((name, i) =>
      ({ name, prior, color: (prior ? older : palette)[i], dash: [[7, 3], [3, 3], [8, 3, 2, 3]][i],
        values: a.points.map(p => (prior ? p.compareSources : p.powerSources)[name][metric]) })))
      .filter(row => !state.focus[metric] || row.name === state.focus[metric]);
    const tip = canvas.nextElementSibling;
    let active = -1, geometry;
    canvas.classList.add("chart-enter");
    canvas.redraw = () => { geometry = plot(canvas, rows, active); };
    const show = index => {
      if (index === active) return;
      active = index;
      canvas.redraw();
      tip.hidden = index < 0;
      if (index < 0) return;
      const tooltipRows = [false, true].flatMap(prior => rows.filter(row => row.prior === prior));
      tip.innerHTML = `<strong>${monthName(a.points[index].month)} · ${metrics[metric].unit}</strong>${tooltipRows.map(row =>
        `<div>${row.prior ? fy(a.compareYear) + " " : ""}${row.name} <b>${number(row.values[index], 2)}</b></div>`).join("")}`;
      tip.style.left = `${Math.max(0, Math.min(canvas.clientWidth - tip.offsetWidth, geometry.x(index) + 8))}px`;
    };
    const clamp = i => Math.min(a.points.length - 1, Math.max(0, i));
    canvas.addEventListener("pointermove", event => {
      if (geometry) show(clamp(geometry.indexAt(event.offsetX)));
    });
    canvas.addEventListener("pointerleave", () => show(-1));
    canvas.addEventListener("focus", () => show(0));
    canvas.addEventListener("blur", () => show(-1));
    canvas.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      show(clamp(active + (event.key === "ArrowLeft" ? -1 : 1)));
    });
    observed.push(canvas);
  });
  const donut = el("mix-chart");
  if (donut) {
    donut.classList.add("chart-enter");
    const mixPalette = ["--mix-grid", "--mix-green", "--mix-dg"].map(name => tokens.getPropertyValue(name).trim());
    connectDonut(donut, mixVolumes(a), mixPalette);
    observed.push(donut);
  }
  observed.forEach(canvas => charts.observe(canvas));
  document.fonts.ready.then(() => observed.forEach(canvas => { if (canvas.isConnected) canvas.redraw(); }));
}

async function filter(scope, controlId = "") {
  if (!state.a || !state.file || state.busy) return;
  state.busy = true;
  document.querySelector(".filters")?.setAttribute("aria-busy", "true");
  el("dashboard-status").textContent = "Updating dashboard.";
  document.querySelectorAll(".filters select").forEach(s => s.disabled = true);
  try {
    const response = await request("/api/analysis", { file: state.file, scope });
    state.a = await response.json();
    if (!state.a.points.some(p => p.month === state.mix)) state.mix = "year";
    el("dashboard-status").textContent = `Showing ${scope.site === "Total" ? "all plants" : scope.site}, ${fy(scope.year)}${scope.compareYear ? ", compared with " + fy(scope.compareYear) : ""}.`;
  } catch (error) { if (state.signedIn) toast(error.message, true); }
  finally {
    state.busy = false;
    const restore = controlId && document.activeElement === document.body;
    render();
    if (restore) el(controlId)?.focus({ preventScroll: true });
  }
}

function openUpload() {
  if (state.busy) return;
  chooseFile(null);
  el("workbook-input").value = "";
  el("file-limit").textContent = `.xlsx · up to ${limitText()}`;
  el("upload-dialog").showModal();
}

function chooseFile(file) {
  if (state.busy) return;
  state.pending = file && file.name.toLowerCase().endsWith(".xlsx") && file.size > 0 && file.size <= state.limit ? file : null;
  el("file-label").textContent = file?.name || "Select a file or drop it here";
  el("upload-message").textContent = file && !state.pending ? `Choose a valid .xlsx file up to ${limitText()}.` : "";
  el("validate").disabled = !state.pending;
}

async function upload() {
  if (!state.pending || state.busy) return;
  state.busy = true;
  el("validate").disabled = true;
  el("upload-message").textContent = "Validating workbook…";
  try {
    const response = await request("/api/upload", { file: state.pending });
    const { source, analysis } = await response.json();
    Object.assign(state, { source, a: analysis, file: state.pending, pending: null, metric: "volume", mix: "year", focus: {} });
    el("upload-dialog").close();
    location.hash = "overview";
    toast(`${source.records} monthly records loaded.`);
  } catch (error) { el("upload-message").textContent = error.message; }
  finally { state.busy = false; el("validate").disabled = !state.pending; render(); }
}

async function downloadTemplate() {
  if (state.busy) return;
  try {
    const response = await request("/api/template", { payload: {} });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await response.blob());
    link.download = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition"))?.[1] ?? "SheetPulse-Template.xlsx";
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  } catch (error) { if (state.signedIn) toast(error.message, true); }
}

el("login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  el("login-message").textContent = "Signing in…";
  try {
    await request("/api/login", { payload: { userId: el("user-id").value, password: el("password").value } });
    setSession(true);
  } catch (error) { el("login-message").textContent = error.message; }
  finally { button.disabled = false; }
});
document.addEventListener("click", async event => {
  const button = event.target.closest("[data-action],[data-metric],[data-source],[data-chart-view]");
  if (!button) return;
  if (button.dataset.chartView) {
    if (state.chartView === button.dataset.chartView) return;
    state.chartView = button.dataset.chartView;
    render();
    document.querySelector(`[data-chart-view="${state.chartView}"]`)?.focus({ preventScroll: true });
    el("dashboard-status").textContent = state.chartView === "bar" ? "Bar chart view." : "Line chart view.";
    return;
  }
  if (button.dataset.source) {
    const { source, sourceMetric } = button.dataset;
    state.focus[sourceMetric] = state.focus[sourceMetric] === source ? null : source;
    render();
    document.querySelector(`[data-source="${source}"][data-source-metric="${sourceMetric}"]`)?.focus();
    return;
  }
  if (button.dataset.metric) {
    state.metric = button.dataset.metric;
    render();
    document.querySelector(`[data-metric="${state.metric}"]`)?.focus();
    return;
  }
  const actions = { upload: openUpload, close: () => { if (!state.busy) el("upload-dialog").close(); },
    choose: () => { if (!state.busy) el("workbook-input").click(); }, validate: upload,
    template: downloadTemplate,
    logout: async () => {
      if (state.busy) return;
      try { await request("/api/logout", { payload: {} }); setSession(false); }
      catch (error) { if (state.signedIn) toast(error.message, true); }
    } };
  await actions[button.dataset.action]?.();
});
document.addEventListener("change", ({ target }) => {
  if (target.id === "workbook-input") chooseFile(target.files[0]);
  if (target.id === "mix") { state.mix = target.value; render(); el("mix")?.focus(); }
  if (["plant", "year", "compare"].includes(target.id)) {
    const year = Number(el("year").value), site = el("plant")?.value ?? "Total";
    const compareYear = el("compare") ? Number(el("compare").value) : state.a.compareYear;
    filter({ year, site, ...(compareYear && compareYear < year ? { compareYear } : {}) }, target.id);
  }
});
const dropZone = el("drop-zone");
dropZone.addEventListener("dragover", event => { event.preventDefault(); dropZone.classList.add("dragging"); });
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
dropZone.addEventListener("drop", event => { event.preventDefault(); dropZone.classList.remove("dragging"); chooseFile(event.dataTransfer.files[0]); });
el("upload-dialog").addEventListener("cancel", event => { if (state.busy) event.preventDefault(); });
function setNavigation(open, restoreFocus = false) {
  el("sidebar").classList.toggle("open", open);
  el("menu").setAttribute("aria-expanded", String(open));
  el("nav-scrim").hidden = !open;
  el("menu").innerHTML = icon(open ? "close" : "menu");
  if (open) el("navigation").querySelector("[aria-current]")?.focus();
  else if (restoreFocus) el("menu").focus();
}

el("navigation").innerHTML = Object.entries(routes).map(([key, name]) =>
  `<a href="#${key}">${icon(key)}<span>${name}</span></a>`).join("");
for (const [action, glyph] of [["upload", "upload"], ["logout", "logout"]]) {
  document.querySelector(`.top-actions [data-action="${action}"]`).insertAdjacentHTML("afterbegin", icon(glyph));
}
el("menu").addEventListener("click", () => {
  const open = el("sidebar").classList.contains("open");
  setNavigation(!open, open);
});
el("nav-scrim").addEventListener("click", () => setNavigation(false, true));
el("navigation").addEventListener("click", event => {
  if (event.target.closest("a") && el("sidebar").classList.contains("open")) {
    setNavigation(false);
    el("main").focus({ preventScroll: true });
  }
});
mobileNav.addEventListener("change", () => setNavigation(false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && el("sidebar").classList.contains("open") && !el("upload-dialog").open) setNavigation(false, true);
});
document.querySelector(".skip-link").addEventListener("click", event => {
  event.preventDefault();
  el("main").focus();
});
window.addEventListener("hashchange", () => {
  setNavigation(false);
  if (currentPage() === "plants" && state.a?.site && state.a.site !== "Total") {
    filter({ year: state.a.year, site: "Total", ...(state.a.compareYear ? { compareYear: state.a.compareYear } : {}) });
  }
  render();
  window.scrollTo(0, 0);
});
request("/api/session").then(response => response.json()).then(data => {
  state.limit = data.uploadLimit;
  setSession(data.signedIn);
}).catch(error => setSession(false, error.message));
