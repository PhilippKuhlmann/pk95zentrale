"use strict";
// Charts, copied from PK95 Monitoring (web/app.js) – keep in sync. The metric names are in boards.js.

const N_COLORS = 6;
const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

function niceTicks(lo, hi, n, unit, minBase = 1) {
  if (!(hi > lo)) hi = lo + 1;
  const bytes = unit === "B" || unit === "B/s";
  let base = minBase;
  if (bytes) while (hi / base >= 1024 && base < 1024 ** 5) base *= 1024;
  if (unit === "s") base = hi >= 2 * 86400 ? 86400 : hi >= 7200 ? 3600 : hi >= 120 ? 60 : 1;
  const l = lo / base, h = hi / base;
  const raw = (h - l) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const r = raw / mag;
  const step = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
  const start = Math.floor(l / step + 1e-9) * step, end = Math.ceil(h / step - 1e-9) * step;
  const ticks = [];
  for (let v = start; v <= end + step / 2 && ticks.length < 20; v += step) ticks.push(+(v * base).toPrecision(12));
  if (ticks.length < 2) ticks.push(+((start + step) * base).toPrecision(12));
  // Rounding up can push the top tick into the next byte unit (e.g. 1000 KiB → 1500 KiB, labelled in MiB
  // as "1,4648"); pick the ticks again in that unit so all labels are round numbers.
  if (bytes && ticks[ticks.length - 1] / base >= 1024 && base < 1024 ** 5) return niceTicks(lo, hi, n, unit, base * 1024);
  return ticks;
}
// fmtAxis labels a y-axis tick. All ticks of an axis share one byte/time unit (picked from the
// largest tick) and as many decimals as the tick step needs, so labels never repeat or round off.
function fmtAxis(v, unit, step = 0, max = Math.abs(v)) {
  const dec = (x) => { for (let d = 0; d < 4; d++) { const y = x * 10 ** d; if (Math.abs(y - Math.round(y)) < 1e-6 * Math.max(1, y)) return d; } return 4; };
  const num = (x, div) => Number(x / div).toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: dec(step / div) });
  if (unit === "B" || unit === "B/s") {
    const u = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
    let i = 0, b = 1;
    while (max / b >= 1024 && i < u.length - 1) { b *= 1024; i++; }
    return num(v, b) + " " + u[i] + (unit === "B/s" ? "/s" : "");
  }
  if (unit === "s") {
    const div = [86400, 3600, 60, 1].find((x) => step >= x && Math.abs(step / x - Math.round(step / x)) < 1e-6) || 1;
    const l = { 86400: " T.", 3600: " Std.", 60: " Min.", 1: " s" }[div];
    return num(v, div) + l;
  }
  if (unit === "d") return num(v, 1) + " T.";
  if (unit === "min") return num(v, 1) + " Min.";
  if (unit === "rpm") return num(v, 1) + NNBSP + "U/min";
  if (unit === "1/s") return num(v, 1) + "/s";
  return num(v, 1) + (unit ? NNBSP + unit : "");
}
const T_STEPS = [60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800, 1209600, 2592000, 7776000];
function timeTicks(from, to, max) {
  const span = to - from;
  const st = T_STEPS.find((s) => span / s <= max) || T_STEPS[T_STEPS.length - 1];
  const out = [];
  if (st >= 2592000) {
    const months = Math.round(st / 2592000), d0 = new Date(from * 1000);
    let d = new Date(d0.getFullYear(), d0.getMonth() + 1, 1);
    while (d.getTime() / 1000 <= to && out.length < 40) { out.push(d.getTime() / 1000); d = new Date(d.getFullYear(), d.getMonth() + months, 1); }
    return { ticks: out, st };
  }
  if (st > 3600) {
    // by the local clock and calendar: a day has 23 or 25 hours when the clock changes
    const d0 = new Date(from * 1000), y = d0.getFullYear(), m = d0.getMonth(), d = d0.getDate();
    const days = Math.max(1, st / 86400), perDay = Math.max(1, 86400 / st), off = (Date.UTC(y, m, d) / 86400000) % days;
    for (let k = 0; out.length < 60; k++) {
      const t = new Date(y, m, d - off + Math.floor(k / perDay) * days, 0, 0, (k % perDay) * st).getTime() / 1000;
      if (t > to) break;
      if (t >= from) out.push(t);
    }
    return { ticks: out, st };
  }
  const tz = new Date(from * 1000).getTimezoneOffset() * 60; // local = utc - tz
  for (let t = Math.ceil((from - tz) / st) * st + tz; t <= to && out.length < 60; t += st) out.push(t);
  return { ticks: out, st };
}
function timeLabel(t, st, span) {
  const d = new Date(t * 1000), p = (x) => String(x).padStart(2, "0");
  if (st >= 2592000) return `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  if (st >= 86400) return `${p(d.getDate())}.${p(d.getMonth() + 1)}.`;
  if (d.getHours() === 0 && d.getMinutes() === 0 && span > 6 * 3600) return `${p(d.getDate())}.${p(d.getMonth() + 1)}.`;
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}
// nearest returns the point closest to t (points are sorted by time).
function nearest(points, t) {
  let lo = 0, hi = points.length - 1;
  if (hi < 0) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (points[m][0] < t) lo = m; else hi = m; }
  return Math.abs(points[lo][0] - t) <= Math.abs(points[hi][0] - t) ? points[lo] : points[hi];
}

// avgOf is the average of a series over the window shown (null = none). Every point stands for the
// same time, so gaps do not count. Ages, running counters, totals and codes have none.
const NO_AVG = /\.(total|budget|pages|status|errors|crc_errors|media_errors|reallocated|uncorrectable)$|^disk\.pending$|[._]age$/;
const avgOK = (name, unit) => unit === "1/s" || (!["d", "h", "s"].includes(unit) && !NO_AVG.test(name));
function avgOf(x, unit) {
  const v = x.trend || !avgOK(x.name, unit) ? [] : (x.points || []).map((p) => p[1]).filter(isNum);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
// avgHTML is the average for the legend.
function avgHTML(x, unit) {
  const v = avgOf(x, unit);
  return v === null ? "" : ` <span class="muted" title="Durchschnitt im gezeigten Zeitraum">Ø ${esc(fmtVal(v, unit))}</span>`;
}
// A chart with more averages than this shows them in the legend only: more lines would hide the values.
const MAX_AVG_LINES = 3;

// chartCls is the colour class of series i of a chart; a series with dash (a total next to the
// used value) is a gray dashed line, a trend (forecast) an amber dashed one; cls sets another class.
const chartCls = (list, i) => (list[i] && list[i].cls ? list[i].cls : list[i] && list[i].trend ? "st" : list[i] && list[i].dash ? "sd" : `s${i % N_COLORS}`);
// drawChart renders one chart (several series of one metric) into box and binds the hover crosshair.
// Series points: [ts, avg, min, max]; null avg or a jump in time is drawn as a gap. A trend series
// (trend: true, dash: true) is one straight line into the future: to is then later than now, and
// nowAt marks the present with a vertical line. win (a chartWindow) makes the chart zoomable:
// dragging over it with the mouse zooms into the marked span, a double click or "−" zooms out,
// "+" zooms in around the selected point. thr {warn, crit, below, h} draws the limits of a threshold
// as lines with the bands beyond them shaded (threshold preview); h overrides the height.
function drawChart(box, list, unit, from, to, step, nowAt, win, thr) {
  const W = Math.max(280, Math.round(box.clientWidth || 600)), H = thr && thr.h ? thr.h : box.closest(".chart-panel.wide") ? 400 : W < 520 ? 190 : 230;
  const PL = 62, PR = 12, PT = 10, PB = 24;
  const iw = W - PL - PR, ih = H - PT - PB;
  const pts = list.map((s) => (s.points || []).filter((p) => p && isNum(p[0])).sort((a, b) => a[0] - b[0]));
  let lo = Infinity, hi = -Infinity;
  pts.forEach((ps) => ps.forEach((p) => {
    if (!isNum(p[1])) return;
    lo = Math.min(lo, p[1], isNum(p[2]) ? p[2] : p[1]);
    hi = Math.max(hi, p[1], isNum(p[3]) ? p[3] : p[1]);
  }));
  const lims = thr ? [thr.warn, thr.crit].filter(isNum) : [];
  lims.forEach((v) => { lo = Math.min(lo, v); hi = Math.max(hi, v); });
  // a limit "unterhalb" is about the low values: values far above it are cut off at the top
  const cap = thr && thr.below && lims.length && Math.max(...lims) > 0 ? Math.max(...lims) * 3 : Infinity;
  const capped = hi > cap;
  if (capped) hi = cap;
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (lo >= 0 && unit !== "V" && unit !== "°C") lo = 0;
  if (unit === "%" && hi <= 100 && lo >= 0) hi = 100;
  if (hi <= lo) hi = lo + (Math.abs(lo) || 1);
  const ticks = niceTicks(lo, hi, ih < 170 ? 4 : 5, unit);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  if (!(to > from)) to = from + 1;
  const X = (t) => PL + ((t - from) / (to - from)) * iw;
  const Y = (v) => PT + ih - ((v - y0) / (y1 - y0)) * ih;
  const f1 = (n) => n.toFixed(1);
  const gapAfter = Math.max((step || 60) * 2.5, 1);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none" aria-hidden="true">`;
  const tStep = ticks[1] - ticks[0], tMax = Math.max(Math.abs(y0), Math.abs(y1));
  ticks.forEach((v) => { const y = f1(Y(v)); s += `<line class="gl" x1="${PL}" x2="${W - PR}" y1="${y}" y2="${y}"/><text class="ax" x="${PL - 6}" y="${(+y + 3.5).toFixed(1)}" text-anchor="end">${esc(fmtAxis(v, unit, tStep, tMax))}</text>`; });
  const tt = timeTicks(from, to, Math.max(2, Math.floor(iw / 84)));
  tt.ticks.forEach((t) => {
    const x = X(t);
    if (x < PL - 0.5 || x > W - PR + 0.5) return;
    s += `<line class="gl gx" x1="${f1(x)}" x2="${f1(x)}" y1="${PT}" y2="${PT + ih}"/><text class="ax" x="${f1(Math.min(Math.max(x, PL + 14), W - PR - 14))}" y="${H - 6}" text-anchor="middle">${esc(timeLabel(t, tt.st, to - from))}</text>`;
  });
  if (lims.length) {
    const yc = (v) => Math.max(PT, Math.min(PT + ih, Y(v)));
    const zone = (a, b, cls) => { const ya = yc(a), yb = yc(b); if (Math.abs(ya - yb) > 0.5) s += `<rect class="tz ${cls}" x="${PL}" y="${f1(Math.min(ya, yb))}" width="${iw}" height="${f1(Math.abs(ya - yb))}"/>`; };
    const edge = thr.below ? y0 : y1;
    if (isNum(thr.crit)) zone(thr.crit, edge, "crit");
    if (isNum(thr.warn)) zone(thr.warn, isNum(thr.crit) ? thr.crit : edge, "warn");
    for (const [v, cls, l] of [[thr.warn, "warn", "Warnung"], [thr.crit, "crit", "Kritisch"]]) {
      if (!isNum(v)) continue;
      const y = Y(v); // the label sits at the left (the recent values are at the right), inside the band
      s += `<line class="tl ${cls}" x1="${PL}" x2="${W - PR}" y1="${f1(y)}" y2="${f1(y)}"/><text class="tlt ${cls}" x="${PL + 6}" y="${f1(Math.max(PT + 10, Math.min(PT + ih - 3, thr.below ? y + 13 : y - 5)))}">${esc(l)} ${thr.below ? "≤" : "≥"} ${esc(fmtVal(v, unit))}</text>`;
    }
  }
  if (isNum(nowAt) && nowAt > from && nowAt < to) { const x = f1(X(nowAt)); s += `<line class="nowl" x1="${x}" x2="${x}" y1="${PT}" y2="${PT + ih}"/>`; }
  const clip = capped ? "cp-" + rid() : "";
  if (clip) s += `<clipPath id="${clip}"><rect x="${PL}" y="${PT}" width="${iw}" height="${ih}"/></clipPath><g clip-path="url(#${clip})">`;
  pts.forEach((ps, i) => {
    const segs = [];
    let cur = [];
    if (list[i].trend) { if (ps.length > 1) segs.push(ps); ps = []; }
    ps.forEach((p, k) => {
      if (!isNum(p[1])) { if (cur.length) segs.push(cur); cur = []; return; }
      if (cur.length && p[0] - ps[k - 1][0] > gapAfter) { segs.push(cur); cur = []; }
      cur.push(p);
    });
    if (cur.length) segs.push(cur);
    const c = chartCls(list, i), dash = !!list[i].dash;
    segs.forEach((g) => {
      const band = !dash && g.some((p) => isNum(p[2]) && isNum(p[3]) && p[2] !== p[3]);
      if (band && g.length > 1) {
        const up = g.map((p) => `${f1(X(p[0]))},${f1(Y(isNum(p[3]) ? p[3] : p[1]))}`), dn = g.slice().reverse().map((p) => `${f1(X(p[0]))},${f1(Y(isNum(p[2]) ? p[2] : p[1]))}`);
        s += `<polygon class="bd ${c}" points="${up.concat(dn).join(" ")}"/>`;
      }
      if (g.length === 1) s += `<circle class="dt ${c}" cx="${f1(X(g[0][0]))}" cy="${f1(Y(g[0][1]))}" r="2"/>`;
      else s += `<path class="ln ${c}${dash ? " dash" : ""}" d="M${g.map((p) => `${f1(X(p[0]))} ${f1(Y(p[1]))}`).join("L")}"/>`;
    });
  });
  if (clip) s += "</g>";
  // the averages as dotted lines up to now, not in the threshold preview (it has the lines of the limits)
  const avgs = thr ? [] : list.map((x, i) => [avgOf(x, unit), i]).filter(([v]) => v !== null);
  if (avgs.length <= MAX_AVG_LINES) avgs.forEach(([v, i]) => {
    if (!pts[i].some((p) => isNum(p[1]) && Math.abs(Y(p[1]) - Y(v)) > 2)) return; // a steady value: the line would only lie on it
    const y = f1(Y(v)); s += `<line class="avl ${chartCls(list, i)}" x1="${PL}" x2="${f1(X(isNum(nowAt) ? Math.min(to, nowAt) : to))}" y1="${y}" y2="${y}"/>`;
  });
  box.dataset.cut = capped ? y1 : "";
  s += `<rect class="zsel" data-zsel x="0" y="${PT}" width="0" height="${ih}" visibility="hidden"/><line class="xh" data-xh x1="-10" x2="-10" y1="${PT}" y2="${PT + ih}" visibility="hidden"/><g data-dots${clip ? ` clip-path="url(#${clip})"` : ""}></g></svg><div class="chart-tip" hidden></div>`;
  box.innerHTML = s;
  const svg = qs("svg", box), tip = qs(".chart-tip", box), xh = qs("[data-xh]", box), dots = qs("[data-dots]", box), zsel = qs("[data-zsel]", box);
  let cur = null, drag = null;
  const tLast = isNum(nowAt) ? Math.min(to, nowAt) : to; // no zooming into a forecast
  const svgX = (e) => { const r = svg.getBoundingClientRect(); return ((e.clientX - r.left) * W) / r.width; };
  const tOf = (x) => from + ((Math.max(PL, Math.min(W - PR, x)) - PL) / iw) * (to - from);
  const placeTip = (x) => {
    const scale = svg.getBoundingClientRect().width / W || 1, px = x * scale, bw = box.clientWidth, tw = tip.offsetWidth;
    tip.style.left = (px + 14 + tw > bw ? Math.max(0, px - 14 - tw) : px + 14) + "px";
    tip.style.top = Math.round(PT * scale) + "px";
  };
  const hide = () => { tip.hidden = true; xh.setAttribute("visibility", "hidden"); dots.innerHTML = ""; };
  const show = (t) => {
    t = Math.max(from, Math.min(to, t));
    const rows = pts.map((ps, i) => {
      if (list[i].trend) { // the straight line at t, from now on
        const [a, b] = [ps[0], ps[ps.length - 1]];
        return a && b && b[0] > a[0] && t > a[0] + gapAfter && t <= b[0] ? { i, p: [t, a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0])] } : null;
      }
      const p = nearest(ps, t); return p && Math.abs(p[0] - t) <= gapAfter && isNum(p[1]) ? { i, p } : null;
    }).filter(Boolean);
    if (!rows.length) { hide(); return; }
    const at = rows.reduce((a, r) => (Math.abs(r.p[0] - t) < Math.abs(a - t) ? r.p[0] : a), rows[0].p[0]);
    cur = at;
    const x = X(at);
    xh.setAttribute("x1", f1(x)); xh.setAttribute("x2", f1(x)); xh.setAttribute("visibility", "visible");
    dots.innerHTML = rows.map((r) => `<circle class="pt ${chartCls(list, r.i)}" cx="${f1(X(r.p[0]))}" cy="${f1(Y(r.p[1]))}" r="3.5"/>`).join("");
    const shown = rows.slice().sort((a, b) => b.p[1] - a.p[1]);
    tip.innerHTML = `<div class="tt-time">${esc(fmtTime(at, true))}</div>` + shown.slice(0, 12).map((r) => {
      const sr = list[r.i], mm = isNum(r.p[2]) && isNum(r.p[3]) && r.p[2] !== r.p[3];
      return `<div class="tt-row"><i class="sw ${chartCls(list, r.i)}"></i><span class="tt-l">${esc(sr.label || sr.instance || metricLabel(sr.name))}</span><span class="v">${esc(fmtVal(r.p[1], unit))}</span></div>${mm ? `<div class="tt-sub">${esc(fmtVal(r.p[2], unit))} … ${esc(fmtVal(r.p[3], unit))}</div>` : ""}`;
    }).join("") + (shown.length > 12 ? `<div class="tt-sub">und ${shown.length - 12} weitere</div>` : "");
    tip.hidden = false;
    placeTip(x);
  };
  // the marked span while dragging: a shaded band and its times in the tooltip
  const markSpan = (e) => {
    drag.t1 = Math.min(tOf(svgX(e)), tLast);
    const a = Math.min(drag.t0, drag.t1), b = Math.max(drag.t0, drag.t1);
    zsel.setAttribute("x", f1(X(a))); zsel.setAttribute("width", f1(X(b) - X(a))); zsel.setAttribute("visibility", "visible");
    xh.setAttribute("visibility", "hidden"); dots.innerHTML = "";
    tip.innerHTML = `<div class="tt-time">${esc(fmtTime(a, true))} bis ${esc(fmtTime(b, true))}</div><div class="tt-hint">Loslassen zum Vergrößern</div>`;
    tip.hidden = false;
    placeTip(X(drag.t1));
  };
  const endDrag = () => { drag = null; zsel.setAttribute("visibility", "hidden"); hide(); };
  svg.addEventListener("pointermove", (e) => {
    if (drag) { markSpan(e); return; }
    const x = svgX(e);
    if (x < PL || x > W - PR) { hide(); return; }
    show(tOf(x));
  });
  svg.addEventListener("pointerleave", () => { if (!drag) hide(); });
  if (win) {
    svg.classList.add("zoomable");
    svg.addEventListener("pointerdown", (e) => {
      const x = svgX(e);
      if (e.button !== 0 || e.pointerType === "touch" || x < PL || x > W - PR) return; // touch scrolls the page
      e.preventDefault(); // no text selection
      drag = { t0: Math.min(tOf(x), tLast), px: e.clientX };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener("pointerup", (e) => {
      if (!drag) return;
      const d = drag, moved = Math.abs(e.clientX - d.px) >= 6;
      endDrag();
      if (moved && isNum(d.t1)) win.zoom(Math.min(d.t0, d.t1), Math.max(d.t0, d.t1));
    });
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("dblclick", (e) => { e.preventDefault(); win.out(); });
  }
  box.onkeydown = (e) => {
    const st = step || (to - from) / 100;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); show((cur ?? to) + (e.key === "ArrowRight" ? st : -st)); }
    else if (e.key === "Home") { e.preventDefault(); show(from); }
    else if (e.key === "End") { e.preventDefault(); show(to); }
    else if (e.key === "Escape") { if (drag) endDrag(); else hide(); }
    else if (win && e.key === "+") { e.preventDefault(); const c = Math.min(cur ?? tLast, tLast), q = (to - from) / 4; win.zoom(c - q, c + q); }
    else if (win && e.key === "-") { e.preventDefault(); win.out(); }
  };
  box.onfocus = () => show(cur ?? to);
  box.onblur = hide;
}
