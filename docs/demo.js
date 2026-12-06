const byId = (id) => document.getElementById(id);
const picker = byId("scenario");
const graph = byId("graph");
const canvas = byId("wires");
const ctx = canvas.getContext("2d");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const nodeButtons = new Map();
const key = (from, to) => from + "/" + to;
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
for (const [index, {title}] of scenarios.entries()) picker.add(new Option(title, String(index)));

function scenario() {
  return scenarios[Number(picker.value)];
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

function renderResult() {
  const output = byId("output");
  output.replaceChildren();
  byId("result-state").textContent = isComplete() ? "已生成" : "待生成";
  if (!isComplete()) {
    create(output, "p", "运行完成后显示案例结论和可核对的明细。", "muted empty");
    return;
  }
  const {value, description, headers, rows} = scenario().result;
  create(output, "h3", value, "result-value");
  create(output, "p", description, "result-description");
  const table = create(output, "table");
  const header = table.createTHead().insertRow();
  for (const title of headers) create(header, "th", title).scope = "col";
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const cell of values) create(row, "td", cell);
  }
}

function updateControls() {
  byId("run").textContent = timer !== null ? "暂停" : position < 0 || isComplete() ? "▶ 运行流程" : "▶ 继续运行";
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
  current = frame.group || [frame];
  for (const entry of current) {
    history.set(entry.id, entry);
    for (const [from, to] of entry.via || []) usedEdges.add(key(from, to));
  }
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
  const axis = w <= 620 ? 1 : 0;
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
  timer = window.setInterval(advance, 1350);
  advance();
});
byId("step").addEventListener("click", advance);
byId("reset").addEventListener("click", reset);
picker.addEventListener("change", reset);
new ResizeObserver(refreshWires).observe(graph);
reset();
