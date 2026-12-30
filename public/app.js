const byId = id => document.getElementById(id);
const paths = {
  logo: 'M3 20h18M6 16v-4m6 4V8m6 8V4',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  trend: 'M3 3v18h18M7 15l4-4 4 2 5-6M16 7h4v4',
  sites: 'M3 21h18M5 21V9l7-4v16M12 21V3l7 4v14M8 13h1m-1 4h1m6-6h1m-1 4h1m-1 4h1',
  list: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h7',
  file: 'M5 3h9l5 5v13H5zM14 3v5h5M8 12h8m-8 4h8',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  upload: 'M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4',
  calendar: 'M4 6h16v15H4zM8 3v6m8-6v6M4 11h16',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  check: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm-5-10 3 3 6-6',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v3M3 7v11a2 2 0 0 0 2 2h15V8H5a2 2 0 0 1-2-1zm17 5h-5v4h5',
  bolt: 'M13 2 4 14h7l-1 8 10-12h-7z',
  steam: 'M5 21h14M7 17c3-3-3-4 0-8m5 8c4-3-4-5 0-12m5 12c3-3-3-4 0-8',
  gauge: 'M4 18a9 9 0 1 1 16 0zm8-3 4-5',
  alert: 'M12 3 2 21h20zM12 9v5m0 3v.2',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm0-11v6m0-10v.2',
  close: 'm6 6 12 12M18 6 6 18',
  menu: 'M4 6h16M4 12h16M4 18h16',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (value, digits = 1) => value == null ? "—" : new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
}).format(value);
const monthFmt = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
const month = value => monthFmt.format(new Date(`${value}-01T00:00:00Z`));
const yearLabel = value => `FY ${value}–${String(value + 1).slice(-2)}`;
const routes = {
  overview: ["Overview", "Executive overview", "Power and steam performance across Dahej and Indrad.", "grid"],
  trends: ["Trends", "Utility trends", "Review monthly spend, weighted rates and reported volumes.", "trend"],
  sites: ["Site comparison", "Site comparison", "Compare reported utility costs, consumption and rates for both plants.", "sites"],
  summary: ["Executive summary", "Executive summary", "Review the largest cost movements, rate exceptions and recommended actions.", "list"],
  sources: ["Data sources", "Data sources", "Upload and validate the monthly utilities workbook.", "folder"],
  reports: ["Reports", "Management reports", "Download the current fiscal year and site selection.", "download"],
};
const state = {
  source: null, analysis: null, chart: "cost", route: "overview",
  loading: false, upload: null, activeFile: null, uploadLimit: 4_000_000,
};
let activeCharts;
let toastTimer;
const colors = { Power: "#2864b4", Steam: "#16a6a0", Prior: "#98a8bc" };

function route() {
  const name = location.hash.slice(1);
  return Object.hasOwn(routes, name) ? name : "overview";
}

async function request(path, data, file) {
  const options = data || file ? {
    method: "POST",
    headers: { "X-Utilities-Request": "1", "Content-Type": file ? "application/octet-stream" : "application/json" },
    body: file ?? JSON.stringify(data),
  } : {};
  if (file) options.headers["X-Workbook-Name"] = encodeURIComponent(file.name);
  const response = await fetch(path, options);
  if (!response.ok) {
    const issue = await response.json().catch(() => ({}));
    throw new Error(issue.error ?? "The request could not be completed.");
  }
  return response;
}

function notify(text, error = false) {
  clearTimeout(toastTimer);
  const toast = byId("toast");
  toast.textContent = text;
  toast.classList.toggle("error", error);
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 7000 : 3800);
}

function pillButton(label, glyph, action, primary = false) {
  return `<button type="button" class="button ${primary ? "primary" : ""}" data-action="${action}">${icon(glyph)}${label}</button>`;
}

function navigation() {
  function link(page) {
    const [label, , , glyph] = routes[page];
    return `<a class="nav-link" href="#${page}" aria-label="${label}" title="${label}" ${state.route === page ? 'aria-current="page"' : ""}>${icon(glyph)}<span>${label}</span></a>`;
  }
  byId("sidebar").innerHTML = `
    <a href="#overview" class="brand" aria-label="ESPL Intelligence dashboard"><div class="logo">${icon("logo")}</div>
      <div><strong>ESPL Intelligence</strong><small>Utilities Reporting</small></div></a>
    <nav aria-label="Primary">
      <div class="nav-group"><p class="nav-caption">Analytics</p>${["overview", "trends", "sites", "summary"].map(link).join("")}</div>
      <div class="nav-group"><p class="nav-caption">Workspace</p>${["sources", "reports"].map(link).join("")}</div>
    </nav>
    <div class="sidebar-bottom"><a href="#sources" class="sidebar-source" aria-label="View active workbook">
      <div class="source-avatar">${icon("file")}</div><div><strong>${state.source?.demo ? "Demo workbook" : "Active workbook"}</strong><small>${state.source ? `${state.source.records} validated records` : "Utilities workspace"}</small></div>
    </a></div>`;
  byId("topbar").innerHTML = `
    <div class="bread"><button type="button" data-action="menu" class="icon-button menu-toggle" aria-label="Toggle navigation" aria-controls="sidebar" aria-expanded="false">${icon("menu")}</button>
      <span>Workspace</span>${icon("right")}<strong>${routes[state.route][0]}</strong></div>
    <div class="actions">${pillButton("Upload Excel", "upload", "upload")}
      <details class="export-menu"><summary class="button primary">${icon("download")}Export report${icon("down")}</summary>
        <div class="export-list">${["pdf", "xlsx"].map(type => `<button type="button" data-action="${type}">${icon("file")}${type === "pdf" ? "Download PDF" : "Download Excel"}</button>`).join("")}</div>
      </details>
    </div>`;
}

function filterBar(a) {
  const select = (id, glyph, label, options, selected) => `<label class="select-wrap">
    <span class="leading">${icon(glyph)}</span><select id="${id}" aria-label="${label}" ${state.loading ? "disabled" : ""}>
    ${options.map(([value, text]) => `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(text)}</option>`).join("")}
    </select><span class="trailing">${icon("down")}</span></label>`;
  return `<div class="filter">
    <div class="filter-controls">
      ${select("filter-year", "calendar", "Fiscal year", a.years.map(y => [y, yearLabel(y)]), a.year)}
      ${state.route === "sites" ? "" : select("filter-site", "sites", "Site", ["All sites", "Dahej", "Indrad"].map(s => [s, s]), a.site)}
    </div>
    <div class="filter-caption ${a.coverage.complete ? "" : "incomplete"}">${icon(a.coverage.complete ? "check" : "alert")}
    ${a.coverage.complete ? `${a.coverage.months} of 12 months reported` : `${a.coverage.records} of ${a.coverage.expected} records reported`}</div>
  </div>`;
}

function movement(value, cost) {
  if (value == null) return '<span>Comparison unavailable</span>';
  const tone = cost && value !== 0 ? value > 0 ? "up-cost" : "down-cost" : "";
  return `<span class="change ${tone}">${value > 0 ? "↑ +" : value < 0 ? "↓ −" : ""}${fmt(Math.abs(value))}%</span><span>vs same period last year</span>`;
}

function cards(a) {
  const t = a.totals;
  const items = [
    ["Total utility spend", t.spend, "lakh", 2, "wallet", "", a.delta.spend, true, "₹"],
    ["Power consumed", t.power.cost == null ? null : t.power.volume / 10, "GWh", 2, "bolt", "", a.delta.powerVolume, false, ""],
    ["Steam produced", t.steam.cost == null ? null : t.steam.volume, "tonnes", 0, "steam", "teal", a.delta.steamVolume, false, ""],
    ["Weighted power rate", t.power.rate, "/ kWh", 2, "gauge", "purple", a.delta.power, true, "₹"],
  ];
  if (state.route === "trends" || state.route === "summary") {
    items.splice(2, 1, ["Weighted steam rate", t.steam.rate, "/ kg", 2, "steam", "teal", a.delta.steam, true, "₹"]);
  }
  return `<section class="cards" aria-label="Key performance indicators">${items.map(([label, value, unit, digits, glyph, tone, delta, cost, prefix]) => `
    <article class="card"><div class="card-top"><div class="tile ${tone}">${icon(glyph)}</div>${label}</div>
      <div class="value">${value == null ? "—" : prefix + fmt(value, digits)} <small>${unit}</small></div>
      <div class="card-foot">${movement(delta, cost)}</div></article>`).join("")}</section>`;
}

function trendPanel() {
  const isCost = state.chart === "cost";
  const isPower = state.chart === "power";
  const legend = isCost ? [["Power", "power"], ["Steam", "steam"]] : [[isPower ? "Power" : "Steam", isPower ? "power" : "steam"], ["Prior year", "prior"]];
  return `<section class="panel">
    <div class="panel-head"><div>
      <h2>${isCost ? "Monthly utility spend" : isPower ? "Monthly power rate" : "Monthly steam rate"}</h2>
      <p>${isCost ? "Power and steam costs in ₹ lakh" : isPower ? "Weighted cost in ₹ per kWh" : "Weighted cost in ₹ per kg"}</p></div>
      <div class="segmented" aria-label="Chart metric">${[["cost", "Spend"], ["power", "Power rate"], ["steam", "Steam rate"]].map(([key, text]) =>
        `<button type="button" data-chart="${key}" aria-pressed="${state.chart === key}">${text}</button>`).join("")}</div>
    </div>
    <div class="chart-legend">${legend.map(([label, tone]) => `<span><i class="dot ${tone}"></i>${label}</span>`).join("")}</div>
    <div class="chart-area"><canvas id="trend-chart" class="trend-canvas" tabindex="0" role="img" aria-label="Monthly trend chart. Use the left and right arrow keys to review points."></canvas><div id="chart-tooltip" class="tooltip" aria-live="polite" hidden></div></div>
  </section>`;
}

function spendPanel(a) {
  const spend = a.totals.spend;
  return `<section class="panel">
    <div class="panel-head"><div><h2>Spend breakdown</h2><p>Share of total utility cost</p></div></div>
    <div class="donut"><canvas id="donut-chart" role="img" aria-label="Power and steam spend shares are listed below."></canvas>
      <div class="donut-label"><strong>${spend == null ? "—" : "₹" + fmt(spend, 0)}</strong><small>Total spend in lakh</small></div>
    </div>
    ${["Power", "Steam"].map(label => {
      const amount = a.totals[label.toLowerCase()].cost;
      return `<div class="mix-line"><span class="mix-name"><i class="dot ${label.toLowerCase()}"></i>${label}</span>
        <span class="mix-amount">${amount == null ? "—" : "₹" + fmt(amount, 1)}<span class="mix-share">${spend && amount != null ? fmt(amount / spend * 100) + "%" : "—"}</span></span></div>`;
    }).join("")}
  </section>`;
}

function findingsPanel(a, expanded = false) {
  return `<section class="panel insights">
    <div class="panel-head"><div><h2>${expanded ? "Findings and actions" : "Executive insights"}</h2>
      <p>${expanded ? "Matched monthly rates and year-on-year spend" : "Key movements for management review"}</p></div>
      ${expanded ? "" : `<a href="#summary" class="text-link">View summary ${icon("arrow")}</a>`}</div>
    <div class="${expanded ? "stacked-findings" : "insight-grid"}">${(expanded ? a.findings : a.findings.slice(0, 3)).map(finding => `
      <article class="finding"><div class="tile ${finding.level === "critical" ? "red" : finding.level === "warning" ? "amber" : ""}">${icon(finding.level === "info" ? "trend" : "alert")}</div>
        <div><strong>${esc(finding.title)}</strong>${finding.level === "critical" ? '<span class="severity">Critical</span>' : finding.level === "warning" ? '<span class="severity warning">Warning</span>' : ""}<p>${esc(finding.text)}</p></div></article>`).join("")}</div>
    ${expanded ? '<p class="data-note">Rate exceptions flag increases of 10% or more versus the same month last year. Increases of 25% or more are marked critical. Each utility shows its largest flagged increase.</p>' : ""}
  </section>`;
}

function table(headers, entries) {
  return `<div class="table-wrap" tabindex="0"><table><thead><tr>${headers.map((header, i) => `<th scope="col" class="${i ? "num" : ""}">${esc(header)}</th>`).join("")}</tr></thead>
    <tbody>${entries.map(entry => `<tr>${entry.map((cell, i) => `<td class="${i ? "num" : ""}">${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function notes(a) {
  return a.warnings.length ? `<section class="panel"><div class="panel-head"><div><h2>Data quality notes</h2></div></div>
    <div class="data-note">${a.warnings.map(note => `<p>${esc(note)}</p>`).join("")}</div></section>` : "";
}

function trends(a) {
  return `${cards(a)}<div class="panel-stack">${trendPanel()}
    <section class="panel"><div class="panel-head"><div><h2>Monthly performance</h2><p>Reported values and matched prior-year spend</p></div></div>
      ${table(["Month", "Power spend, ₹ lakh", "Steam spend, ₹ lakh", "Total spend, ₹ lakh", "Prior spend, ₹ lakh", "Power rate, ₹/kWh", "Steam rate, ₹/kg"],
        a.points.map(p => [month(p.month), fmt(p.values.power.cost, 2), fmt(p.values.steam.cost, 2), fmt(p.values.spend, 2),
          fmt(p.prior.spend, 2), fmt(p.values.power.rate, 2), fmt(p.values.steam.rate, 2)]))}</section>
    <section class="panel"><div class="panel-head"><div><h2>Cost and volume by source</h2><p>Quantities in lakh kWh for power and tonnes for steam</p></div></div>
      ${table(["Source", "Utility", "Quantity", "Cost, ₹ lakh", "Rate, ₹/kWh or ₹/kg"],
        a.mix.map(row => [row.name, row.utility, fmt(row.volume, 2), fmt(row.cost, 2), fmt(row.rate, 2)]))}</section></div>`;
}

function sites(a) {
  const metric = (record, key, property, scale = 1) => fmt(record[key].cost == null ? null : (record[key][property] == null ? null : record[key][property] * scale), 2);
  return `<div class="panel-stack"><section class="panel"><div class="panel-head"><div><h2>Utility spend by site</h2><p>Power and steam costs in ₹ lakh</p></div></div>
    <div class="chart-legend"><span><i class="dot"></i>Power</span><span><i class="dot steam"></i>Steam</span></div>
    <div class="site-bars">${a.sites.map((site, i) =>
      `<div><div class="bar-label"><strong>${site.name}</strong><span>${site.spend == null ? "—" : "₹" + fmt(site.spend, 2) + " lakh"}</span></div>
        <div class="bar-track"><canvas id="site-bar-${i}" role="img" aria-label="${site.name} power and steam spend, detailed below"></canvas></div></div>`).join("")}</div></section>
    <section class="panel"><div class="panel-head"><div><h2>Site operating metrics</h2><p>Weighted rates use reported costs and volumes</p></div></div>
      ${table(["Site", "Power spend, ₹ lakh", "Steam spend, ₹ lakh", "Power, GWh", "Steam, tonnes", "Power rate, ₹/kWh", "Steam rate, ₹/kg"],
        a.sites.map(s => [s.name, fmt(s.power.cost, 2), fmt(s.steam.cost, 2), metric(s, "power", "volume", .1),
          metric(s, "steam", "volume"), metric(s, "power", "rate"), metric(s, "steam", "rate")]))}</section>${notes(a)}</div>`;
}

function sources(a) {
  const source = state.source;
  return `<div class="panel-stack"><section class="panel">
    <div class="panel-head"><div><h2>Active workbook</h2><p>${source.demo ? "Supplied demonstration data" : "Validated upload for this session"}</p></div></div>
    <div class="source-file"><div class="tile teal">${icon("file")}</div><div><strong>${esc(source.name)}</strong>
    <p>${source.records} monthly site-utility records · ${month(source.first)} to ${month(source.last)} · ${source.warningCount} validation notes</p></div></div>
    <div class="source-actions">${pillButton("Upload workbook", "upload", "upload", true)}${pillButton("Download blank template", "download", "template")}
      ${source.demo ? "" : pillButton("Load demo workbook", "folder", "demo")}</div></section>
    <section class="panel"><div class="panel-head"><div><h2>Template requirements</h2><p>Excel .xlsx files up to ${uploadLimitLabel()}</p></div></div>
      ${table(["Utility", "Required worksheets", "Quantity unit", "Cost unit"], [
        ["Power", "POWER-Dahej, POWER-Indrad", "Lakh kWh", "Lakh INR"],
        ["Steam", "STEAM-Dahej, STEAM-Indrad", "Tonnes", "Lakh INR"],
      ])}<p class="data-note">Keep the column headers and units in place. Enter one record per month per sheet, using an Excel date on the first of the month. Enter zero for unused sources and leave future months empty. Save the workbook in Excel after recalculating any input formulas.</p>
      <p class="data-note">The dashboard recalculates totals and weighted rates from source quantities and costs. ${source.token === "upload" ? "The workbook is available for the current browser tab. Refreshing the dashboard reloads the demo." : "The dashboard reads saved input values from the workbook."}</p></section>${notes(a)}</div>`;
}

function reports() {
  return `<div class="reports">${[
    ["Executive PDF", "Presentation-ready KPI summary, monthly spend chart, recommendations and reporting notes.", "pdf", "Download PDF"],
    ["Excel analysis", "Formatted executive summary, monthly performance, traceable input rows and review items.", "xlsx", "Download Excel"],
  ].map(([title, description, action, label]) => `<section class="panel report-card"><div class="tile ${action === "xlsx" ? "teal" : ""}">${icon("file")}</div>
    <h2 class="section-title">${title}</h2><p>${description}</p>${pillButton(label, "download", action, true)}</section>`).join("")}</div>`;
}

function render() {
  const a = state.analysis;
  const [label, title, subhead] = routes[state.route];
  navigation();
  document.title = `${label} | ESPL Intelligence`;
  if (!a) return;
  const view = {
    overview: () => `${cards(a)}<div class="chart-grid">${trendPanel()}${spendPanel(a)}</div>${findingsPanel(a)}`,
    trends: () => trends(a),
    sites: () => sites(a),
    summary: () => `${cards(a)}<div class="panel-stack">${findingsPanel(a, true)}${notes(a)}</div>`,
    sources: () => sources(a),
    reports,
  };
  byId("main").innerHTML = `<div class="page-head"><div><h1>${title}</h1><p>${subhead}</p></div>
    <div class="period-note">${icon("calendar")}${a.period}</div></div>
    ${state.route === "sources" ? "" : filterBar(a)}
    ${view[state.route]()}
    <footer class="footer"><span>Source: ${esc(state.source.name)}</span>
      <span>${a.coverage.comparable ? "Comparison: " + a.comparison : "Matched prior-year baseline unavailable"}</span></footer>`;
  attachCharts();
}

function canvasContext(canvas) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const pixel = window.devicePixelRatio || 1;
  canvas.width = width * pixel;
  canvas.height = height * pixel;
  const context = canvas.getContext("2d");
  context.scale(pixel, pixel);
  return { context, width, height };
}

function chartSeries() {
  const mode = state.chart;
  if (mode === "cost") return [
    { name: "Power", values: state.analysis.points.map(p => p.values.power.cost) },
    { name: "Steam", values: state.analysis.points.map(p => p.values.steam.cost) },
  ];
  const name = mode === "power" ? "Power" : "Steam";
  return [
    { name, values: state.analysis.points.map(p => p.values[mode].rate) },
    { name: "Prior", values: state.analysis.points.map(p => p.prior[mode].rate) },
  ];
}

function drawTrend(canvas, series, selected = -1) {
  const { context: c, width, height } = canvasContext(canvas);
  const bounds = { left: 45, right: width - 15, top: 12, bottom: height - 26 };
  const max = Math.max(0, ...series.flatMap(line => line.values.filter(value => value !== null)));
  const rough = max / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find(candidate => candidate * power >= rough) * power;
  const points = state.analysis.points;
  const x = i => bounds.left + (bounds.right - bounds.left) * (points.length === 1 ? .5 : i / (points.length - 1));
  const y = value => bounds.bottom - (bounds.bottom - bounds.top) * value / (step * 4);
  c.font = '11px Inter, "Segoe UI", sans-serif';
  c.fillStyle = "#56667b";
  for (let tick = 0; tick <= 4; tick++) {
    const py = y(tick * step);
    c.beginPath();
    c.strokeStyle = "#e5ebf2";
    c.moveTo(bounds.left, py);
    c.lineTo(bounds.right, py);
    c.stroke();
    c.textAlign = "right";
    c.fillText(fmt(tick * step, step >= 1 ? 0 : 2), bounds.left - 7, py + 4);
  }
  const stride = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor((width - 55) / 44))));
  c.textAlign = "center";
  points.forEach((point, i) => {
    if (i % stride === 0) c.fillText(point.label, x(i), height - 8);
  });
  for (const item of series) {
    const groups = [];
    let group = [];
    item.values.forEach((value, i) => {
      if (value == null) {
        if (group.length) groups.push(group);
        group = [];
      } else group.push([x(i), y(value)]);
    });
    if (group.length) groups.push(group);
    const isPrior = item.name === "Prior";
    for (const line of groups) {
      const [first, last] = [line[0], line.at(-1)];
      const color = colors[item.name];
      if (line.length > 1 && !isPrior) {
        const fill = c.createLinearGradient(0, bounds.top, 0, bounds.bottom);
        fill.addColorStop(0, color + "27");
        fill.addColorStop(1, color + "02");
        c.beginPath();
        c.moveTo(first[0], bounds.bottom);
        line.forEach(p => c.lineTo(...p));
        c.lineTo(last[0], bounds.bottom);
        c.closePath();
        c.fillStyle = fill;
        c.fill();
      }
      c.beginPath();
      c.moveTo(...first);
      line.slice(1).forEach(p => c.lineTo(...p));
      c.lineWidth = 2.4;
      c.strokeStyle = color;
      c.setLineDash(isPrior ? [5, 4] : []);
      c.stroke();
      c.setLineDash([]);
      for (const point of line) {
        if (line.length > 12 && (selected < 0 || Math.abs(x(selected) - point[0]) > .5)) continue;
        c.beginPath();
        c.arc(...point, 3.4, 0, Math.PI * 2);
        c.fillStyle = "#fff";
        c.fill();
        c.lineWidth = 1.8;
        c.stroke();
      }
    }
  }
  if (selected >= 0) {
    c.beginPath();
    c.moveTo(x(selected), bounds.top);
    c.lineTo(x(selected), bounds.bottom);
    c.strokeStyle = "#9eb0c9";
    c.lineWidth = 1;
    c.setLineDash([3, 4]);
    c.stroke();
  }
  return { x, bounds };
}

function attachCharts() {
  activeCharts?.disconnect();
  activeCharts = new ResizeObserver(entries => {
    for (const { target } of entries) target.redraw();
  });
  const objects = [];
  const canvas = byId("trend-chart");
  if (canvas) {
    const tip = byId("chart-tooltip");
    const series = chartSeries();
    let selected = -1;
    let geometry;
    canvas.redraw = () => { geometry = drawTrend(canvas, series, selected); };
    const change = index => {
      selected = index;
      canvas.redraw();
      tip.hidden = index < 0;
      if (index < 0) return;
      tip.innerHTML = `<strong>${month(state.analysis.points[index].month)}</strong>` + series.map(s =>
        `<div>${s.name === "Prior" ? "Prior year" : s.name}: ${s.values[index] == null ? "—" : "₹" + fmt(s.values[index], 2)}</div>`).join("");
      tip.style.left = `${Math.min(canvas.clientWidth - tip.offsetWidth, Math.max(0, geometry.x(index) + 8))}px`;
    };
    canvas.addEventListener("pointermove", e => {
      if (!geometry) return;
      const position = (e.offsetX - geometry.bounds.left) / (geometry.bounds.right - geometry.bounds.left);
      change(Math.max(0, Math.min(series[0].values.length - 1, Math.round(position * (series[0].values.length - 1)))));
    });
    canvas.addEventListener("pointerleave", () => change(-1));
    canvas.addEventListener("focus", () => change(0));
    canvas.addEventListener("blur", () => change(-1));
    canvas.addEventListener("keydown", e => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      change(Math.max(0, Math.min(series[0].values.length - 1, selected + (e.key === "ArrowLeft" ? -1 : 1))));
    });
    objects.push(canvas);
  }
  const donut = byId("donut-chart");
  if (donut) {
    donut.redraw = () => {
      const { context: c, width, height } = canvasContext(donut);
      const tally = state.analysis.totals;
      const start = -Math.PI / 2;
      const angle = Math.PI * 2;
      let cursor = start;
      c.lineWidth = 15;
      const arc = (from, to, color) => {
        c.beginPath();
        c.arc(width / 2, height / 2, Math.min(width, height) / 2 - 12, from, to);
        c.strokeStyle = color;
        c.stroke();
      };
      arc(start, start + angle, "#edf2f8");
      const positive = ["Power", "Steam"].filter(name => tally[name.toLowerCase()].cost > 0);
      for (const name of positive) {
        const sweep = tally[name.toLowerCase()].cost / tally.spend * angle;
        const gap = positive.length > 1 ? Math.min(.035, sweep / 4) : 0;
        arc(cursor + gap, cursor + sweep - gap, colors[name]);
        cursor += sweep;
      }
    };
    objects.push(donut);
  }
  state.analysis.sites.forEach((record, i, all) => {
    const bar = byId(`site-bar-${i}`);
    if (!bar) return;
    bar.redraw = () => {
      const { context: c, width, height } = canvasContext(bar);
      const max = Math.max(1, ...all.map(site => site.spend || 0));
      const power = (record.power.cost || 0) / max * width;
      c.fillStyle = colors.Power;
      c.fillRect(0, 0, power, height);
      c.fillStyle = colors.Steam;
      c.fillRect(power, 0, (record.steam.cost || 0) / max * width, height);
    };
    objects.push(bar);
  });
  objects.forEach(target => activeCharts.observe(target));
}

function selection() {
  return { token: state.source.token, year: state.analysis.year, site: state.route === "sites" ? "All sites" : state.analysis.site };
}

function uploadLimitLabel() {
  return `${Math.floor(state.uploadLimit / 1_000_000)} MB`;
}

function requestSelection(path, scope) {
  if (scope.token !== "upload") return request(path, scope);
  if (!state.activeFile) throw new Error("Select the workbook again to continue.");
  const params = new URLSearchParams({ year: scope.year, site: scope.site });
  return request(`${path}?${params}`, null, state.activeFile);
}

async function updateFilters(year, site) {
  if (state.loading) return;
  if (year === state.analysis.year && site === state.analysis.site) return;
  state.loading = true;
  for (const id of ["filter-year", "filter-site"]) {
    if (byId(id)) byId(id).disabled = true;
  }
  try {
    const response = await requestSelection("/api/analysis", { token: state.source.token, year, site });
    state.analysis = await response.json();
  } catch (error) {
    notify(error.message, true);
  } finally {
    state.loading = false;
    render();
  }
}

async function download(kind) {
  if ((kind !== "template" && !state.analysis) || state.loading) return;
  const menu = document.querySelector(".export-menu");
  if (menu) menu.open = false;
  notify(kind === "template" ? "Preparing the upload template…" : "Preparing your report…");
  try {
    const response = kind === "template" ? await request("/api/template", {})
      : await requestSelection(`/api/report/${kind}`, selection());
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = href;
    link.download = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition"))?.[1] || "Utilities-Report";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
    notify(`${kind === "pdf" ? "PDF report" : kind === "template" ? "Excel template" : "Excel report"} downloaded.`);
  } catch (error) {
    notify(error.message, true);
  }
}

function openUpload() {
  state.upload = null;
  const dialog = byId("upload-dialog");
  byId("upload-content").innerHTML = `<div class="row-head"><h2 id="upload-title">Upload Excel workbook</h2><button type="button" class="icon-button" data-action="close-upload" aria-label="Close upload">${icon("close")}</button></div>
    <p>Use the power and steam reporting template for Dahej and Indrad.</p>
    <input type="file" id="workbook-input" accept=".xlsx" hidden>
    <button type="button" id="drop-zone" class="drop-zone" data-action="choose-file"><span class="tile">${icon("upload")}</span><strong id="file-label">Select a file or drop it here</strong><small>.xlsx, up to ${uploadLimitLabel()}</small></button>
    <div id="upload-message" class="upload-message" role="status"></div>
    <div class="dialog-actions">${pillButton("Download template", "download", "template")}
      <button type="button" class="button primary" data-action="validate" id="validate-button" disabled>${icon("check")}Validate and load</button></div>`;
  const drop = byId("drop-zone");
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("dragging"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", e => {
    e.preventDefault();
    drop.classList.remove("dragging");
    selectFile(e.dataTransfer.files[0]);
  });
  dialog.showModal();
}

function selectFile(file) {
  if (state.loading) return;
  const message = byId("upload-message");
  message.classList.remove("error");
  message.textContent = "";
  state.upload = null;
  byId("validate-button").disabled = true;
  byId("file-label").textContent = file?.name || "Select a file or drop it here";
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > state.uploadLimit || !file.size) {
    message.classList.add("error");
    message.textContent = `Choose a valid .xlsx workbook up to ${uploadLimitLabel()}.`;
    return;
  }
  state.upload = file;
  byId("validate-button").disabled = false;
}

async function upload() {
  if (!state.upload || state.loading) return;
  state.loading = true;
  byId("validate-button").disabled = true;
  const message = byId("upload-message");
  message.classList.remove("error");
  message.textContent = "Validating headers, units and monthly records…";
  try {
    const response = await request("/api/upload", null, state.upload);
    const { source, analysis, uploadLimit = state.uploadLimit } = await response.json();
    Object.assign(state, { source, analysis, uploadLimit, chart: "cost", activeFile: state.upload });
    byId("upload-dialog").close();
    location.hash = "overview";
    notify(`${source.records} monthly records loaded.`);
  } catch (error) {
    message.classList.add("error");
    message.textContent = error.message;
  } finally {
    state.loading = false;
    byId("validate-button").disabled = !state.upload;
    render();
  }
}

async function loadDemo() {
  try {
    const response = await request("/api/demo");
    const { source, analysis, uploadLimit = state.uploadLimit } = await response.json();
    Object.assign(state, { source, analysis, uploadLimit, chart: "cost", activeFile: null });
    render();
  } catch (error) {
    notify(error.message, true);
    if (!state.analysis) byId("main").textContent = "The workspace could not load. Refresh to try again.";
  }
}

document.addEventListener("click", event => {
  const button = event.target.closest("[data-action], [data-chart]");
  if (!button) {
    const exportMenu = document.querySelector(".export-menu");
    if (exportMenu && !event.target.closest(".export-menu")) exportMenu.open = false;
    return;
  }
  if (button.dataset.chart) {
    state.chart = button.dataset.chart;
    render();
    document.querySelector(`[data-chart="${state.chart}"]`)?.focus();
    return;
  }
  const actions = {
    menu: () => button.setAttribute("aria-expanded", String(byId("sidebar").classList.toggle("open"))),
    upload: openUpload,
    "close-upload": () => { if (!state.loading) byId("upload-dialog").close(); },
    "choose-file": () => { if (!state.loading) byId("workbook-input").click(); },
    validate: upload,
    demo: loadDemo,
    pdf: () => download("pdf"),
    xlsx: () => download("xlsx"),
    template: () => download("template"),
  };
  actions[button.dataset.action]?.();
});
document.addEventListener("change", event => {
  if (event.target.id === "workbook-input") selectFile(event.target.files[0]);
  if (event.target.id === "filter-year") updateFilters(Number(event.target.value), byId("filter-site")?.value ?? "All sites");
  if (event.target.id === "filter-site") updateFilters(Number(byId("filter-year").value), event.target.value);
});
byId("upload-dialog").addEventListener("cancel", event => { if (state.loading) event.preventDefault(); });
window.addEventListener("hashchange", () => {
  if (location.hash === "#main") return;
  state.route = route();
  byId("sidebar").classList.remove("open");
  if (state.route === "sites" && state.analysis?.site !== "All sites") {
    if (state.analysis) updateFilters(state.analysis.year, "All sites");
  }
  render();
  window.scrollTo(0, 0);
});
state.route = route();
render();
loadDemo();
