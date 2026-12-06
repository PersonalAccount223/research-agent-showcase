const byId = (id) => document.getElementById(id);
const caseList = byId("scenario");
const graph = byId("graph");
const canvas = byId("wires");
const ctx = canvas.getContext("2d");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const nodeButtons = new Map();
const key = (from, to) => from + "/" + to;
let caseIndex = 0;
let position = -1;
let selected = nodes[0][0];
let timer = null;
let frameRequest = 0;
let animationStart = 0;
let current = [];
let history = new Map();
let usedEdges = new Set();
let selectedEvent = null;

function create(parent, tag, value, className) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

for (const [id, label, descriptor, x, y] of nodes) {
  const button = create(byId("nodes"), "button", undefined, "node");
  button.type = "button";
  button.style.setProperty("--x", x + "%");
  button.style.setProperty("--y", y + "%");
  create(button, "span", label, "node-name");
  create(button, "small", descriptor);
  button.addEventListener("click", () => {
    selected = id;
    selectedEvent = null;
    renderNodes();
    renderDetail();
  });
  nodeButtons.set(id, button);
}
const caseButtons = scenarios.map(({name}, index) => {
  const button = create(caseList, "button", name, "case-button");
  button.type = "button";
  button.addEventListener("click", () => loadCase(index));
  return button;
});

function showView(name) {
  const showResult = name === "result";
  byId("result-view").hidden = !showResult;
  byId("trace-view").hidden = showResult;
  byId("show-result").setAttribute("aria-pressed", String(showResult));
  byId("show-trace").setAttribute("aria-pressed", String(!showResult));
  if (!showResult) refreshWires();
}

function records(frame) {
  return frame.group || [frame];
}

function record(entry) {
  history.set(entry.id, entry);
  for (const [from, to] of entry.via || []) usedEdges.add(key(from, to));
}

function loadCase(index) {
  caseIndex = index;
  reset();
  const { title, context, frames } = scenario();
  byId("case-question").textContent = title;
  byId("case-context").textContent = context;
  caseButtons.forEach((button, item) => button.setAttribute("aria-pressed", String(item === index)));
  for (const frame of frames) {
    current = records(frame);
    current.forEach(record);
    addEvents();
  }
  selected = current[current.length - 1].id;
  current = [];
  position = frames.length - 1;
  renderNodes();
  renderDetail();
  renderResult();
  updateControls();
  showView("result");
}

function scenario() {
  return scenarios[caseIndex];
}

function isComplete() {
  return position === scenario().frames.length - 1;
}

function renderNodes() {
  for (const [id, button] of nodeButtons) {
    const active = current.find((item) => item.id === id);
    button.dataset.state = active ? (active.warning ? "warning" : "active") : history.has(id) ? "done" : "waiting";
    button.setAttribute("aria-pressed", String(selected === id));
  }
}

function renderDetail() {
  const detail = byId("detail");
  detail.replaceChildren();
  const [, label, descriptor] = nodes.find(([id]) => id === selected);
  const entry = selectedEvent || history.get(selected);
  const active = !selectedEvent && current.some(({id}) => id === selected);
  byId("node-state").textContent = selectedEvent ? "历史记录" : active ? "当前节点" : entry ? "已执行" : "等待执行";
  create(detail, "p", descriptor, "detail-type");
  create(detail, "h3", label);
  if (!entry) {
    create(detail, "p", "运行到这里后，可以查看这一步收到什么、交给下一步什么。", "muted empty");
    return;
  }
  create(detail, "p", entry.summary, entry.warning ? "summary warning" : "summary");
  for (const [caption, value, code] of [["输入", entry.input], ["输出", entry.output, entry.code]]) {
    create(detail, "h4", caption);
    create(detail, code ? "pre" : "p", value, code ? "payload code" : "payload");
  }
  if (entry.note) create(detail, "p", entry.note, "muted params");
}

function addEvents() {
  const list = byId("events");
  for (const entry of current) {
    const row = document.createElement("li");
    const button = create(row, "button", undefined, entry.warning ? "event warning" : "event");
    button.type = "button";
    create(button, "span", String(list.children.length + 1).padStart(2, "0"), "sequence");
    create(button, "span", entry.summary);
    button.addEventListener("click", () => {
      selected = entry.id;
      selectedEvent = entry;
      renderNodes();
      renderDetail();
    });
    list.prepend(row);
  }
  byId("event-count").textContent = list.children.length + " 条";
}

function downloadResult(result) {
  const isQuery = Boolean(result.sql);
  const csvCell = (value) => '"' + value.replaceAll('"', '""') + '"';
  const content = isQuery
    ? '\ufeff' + [result.headers, ...result.rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
    : [
        '# ' + scenario().title, '', '## 调研建议', '', result.value + '。' + result.description,
        '', '## 证据', '', ...result.rows.map(([source, finding]) => '- ' + source + '：' + finding),
        '', '数据来源：模拟案例。', '',
      ].join('\n');
  const type = isQuery ? 'text/csv;charset=utf-8' : 'text/markdown;charset=utf-8';
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = scenario().name + (isQuery ? '-明细.csv' : '-报告.md');
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderResult() {
  const output = byId("output");
  output.replaceChildren();

  if (!isComplete()) {
    create(output, "p", "本次结果还在生成，可切换到执行过程查看进度。", "muted empty");
    return;
  }
  const result = scenario().result;
  const {value, description, facts, headers, rows, sql, params} = result;
  const overview = create(output, "div", undefined, "result-overview");
  create(overview, "p", sql ? "统计结果" : "决策建议", "result-label");
  create(overview, "h3", value, "result-value");
  create(overview, "p", description, "result-description");
  const metrics = create(output, "dl", undefined, "metrics");
  for (const [label, figure] of facts) {
    const metric = create(metrics, "div");
    create(metric, "dt", label);
    create(metric, "dd", figure);
  }
  const tableHeader = create(output, "div", undefined, "output-heading");
  create(tableHeader, "h3", sql ? "命中订单" : "证据和依据");
  const download = create(tableHeader, "button", sql ? "下载明细" : "下载报告");
  download.type = "button";
  download.addEventListener("click", () => downloadResult(result));

  const table = create(output, "table");
  const header = table.createTHead().insertRow();
  for (const title of headers) create(header, "th", title).scope = "col";
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const cell of values) create(row, "td", cell);
  }
  if (sql) {
    const disclosure = create(output, "details", undefined, "sql-preview");
    create(disclosure, "summary", "查看执行 SQL");
    create(disclosure, "pre", sql);
    create(disclosure, "p", params);
  }
}

function updateControls() {
  byId("run").textContent = timer !== null ? "暂停" : position < 0 || isComplete() ? document.body.dataset.runLabel : "继续执行";
  byId("run-state").textContent = isComplete() ? "案例结果已就绪" : timer !== null ? "正在处理案例" : position < 0 ? "等待执行" : "已暂停，可继续执行";
  byId("step").disabled = timer !== null || isComplete();
  byId("status").textContent = position < 0 ? "等待运行" : isComplete() ? "流程完成" : "阶段 " + (position + 1) + " / " + scenario().frames.length;
}

function reset() {
  pause();
  position = -1;
  selected = nodes[0][0];
  selectedEvent = null;
  current = [];
  history = new Map();
  usedEdges = new Set();
  byId("events").replaceChildren();
  addEvents();
  updateControls();
  renderNodes();
  renderDetail();
  renderResult();
  refreshWires();
}

function pause() {
  window.clearInterval(timer);
  timer = null;
  updateControls();
}

function advance() {
  if (isComplete()) return;
  const frame = scenario().frames[++position];
  current = records(frame);
  current.forEach(record);
  selected = current[0].id;
  selectedEvent = null;
  if (isComplete()) pause();
  addEvents();
  renderNodes();
  renderDetail();
  renderResult();
  updateControls();
  refreshWires();
}

function pathPoint(points, t) {
  const u = 1 - t;
  return [0, 1].map((axis) => u**3 * points[0][axis] + 3*u*u*t * points[1][axis] +
    3*u*t*t * points[2][axis] + t**3 * points[3][axis]);
}

function drawWires(now = 0) {
  const {clientWidth:w, clientHeight:h} = graph;
  if (!w || !h || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const axis = h > 400 ? 1 : 0;
  const bounds = graph.getBoundingClientRect();
  const location = new Map([...nodeButtons].map(([id, button]) => {
    const rect = button.getBoundingClientRect();
    return [id, [rect.left + rect.width / 2 - bounds.left, rect.top + rect.height / 2 - bounds.top]];
  }));
  const active = new Set(current.flatMap(({via}) => (via || []).map(([a,b])=>key(a,b))));
  const elapsed = now - animationStart;
  const animate = !reducedMotion.matches && elapsed < 1050 && active.size > 0;

  for (const [from, to, branch] of edges) {
    const a = location.get(from);
    const b = location.get(to);
    const label = key(from,to);
    const live = active.has(label);
    const visited = usedEdges.has(label);
    const span = Math.abs(b[axis] - a[axis]);
    const reverse = branch && b[axis] < a[axis];
    const cycle = branch && edges.some(([start, end]) => start === to && end === from);
    const bend = reverse ? 44 : cycle ? -12 : span * .55;
    const startControl = [...a];
    const endControl = [...b];
    startControl[axis] += bend;
    endControl[axis] -= bend;
    const points = [a, startControl, endControl, b];
    ctx.setLineDash(branch && !live ? [4,5] : []);
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.bezierCurveTo(...points[1], ...points[2], ...b);
    ctx.strokeStyle = branch ? (live ? "#ffc47b" : visited ? "#a77147" : "#765239") :
      live ? "#b4f8d3" : visited ? "#5eab8e" : "#3d5558";
    ctx.lineWidth = live ? 1.9 : 1.2;
    ctx.stroke();
    if (!live) continue;
    const phase = animate ? Math.max(0,elapsed / 1050) : .7;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = 11;
    for (const [offset, opacity] of [[0, 1], [.09, .54], [.18, .25]]) {
      const tip = .12 + .78 * phase - offset;
      if (tip <= 0) continue;
      ctx.globalAlpha = opacity;
      ctx.lineWidth = 2.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(...pathPoint(points, Math.max(0, tip - .075)));
      ctx.lineTo(...pathPoint(points, tip - .035 < 0 ? 0 : tip - .035));
      ctx.lineTo(...pathPoint(points, tip));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = "butt";
    ctx.shadowBlur = 0;
  }
  if (animate) frameRequest = requestAnimationFrame(drawWires);
}

function refreshWires() {
  cancelAnimationFrame(frameRequest);
  animationStart = performance.now();
  drawWires(animationStart);
}

byId("run").addEventListener("click", () => {
  if (timer !== null) {
    pause();
    return;
  }
  if (isComplete()) reset();
  showView("trace");
  timer = window.setInterval(advance, 1150);
  advance();
});
byId("step").addEventListener("click", advance);
byId("reset").addEventListener("click", reset);
byId("show-result").addEventListener("click", () => showView("result"));
byId("show-trace").addEventListener("click", () => showView("trace"));
new ResizeObserver(refreshWires).observe(graph);
loadCase(0);
