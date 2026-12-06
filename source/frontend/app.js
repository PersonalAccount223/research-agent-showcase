'use strict';
const $ = id => document.getElementById(id);
let threadId = sessionStorage.getItem('deepsearch-thread') || crypto.randomUUID();
let socket, heartbeat, reconnectTimer, generation = 0, connectPromise;
let sessionPath = sessionStorage.getItem('deepsearch-path') || '';
let busy = false, uploading = false, eventCount = 0;
const uploaded = [];
function notice(text = '', error = false) { $('notice').textContent = text; $('notice').classList.toggle('error', error); }
function controls() { $('submit').disabled = busy || uploading; $('new-session').disabled = busy || uploading; $('file-input').disabled = busy || uploading; $('task-status').textContent = uploading ? '正在上传' : busy ? '执行中' : '等待提问'; }
function addMessage(role, text) {
  $('welcome')?.remove();
  const item = document.createElement('article'); item.className = `message ${role}`;
  const label = document.createElement('div'); label.className = 'message-label'; label.textContent = role === 'user' ? '你' : role === 'error' ? '执行异常' : 'DeepSearch';
  const content = document.createElement('div'); content.className = 'message-content'; content.textContent = text;
  item.append(label, content); $('messages').append(item); item.scrollIntoView({block:'nearest'});
}
function contentText(value) { return typeof value === 'string' ? value : Array.isArray(value) ? value.map(part => typeof part === 'string' ? part : part.text || '').join('\n') : JSON.stringify(value ?? ''); }
function addEvent(message, error = false) {
  if (!eventCount) $('events').replaceChildren();
  eventCount++; $('event-count').textContent = `${eventCount} 条事件`;
  const item = document.createElement('div'); item.className = `event${error ? ' error' : ''}`;
  const label = document.createElement('div'); label.className = 'event-label'; label.textContent = message;
  const time = document.createElement('time'); time.textContent = new Date().toLocaleTimeString('zh-CN');
  item.append(label, time); $('events').append(item); $('events').scrollTop = $('events').scrollHeight;
}
async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(typeof data.detail === 'string' ? data.detail : data.error || `请求失败 (${response.status})`);
  return data;
}
async function refreshFiles() {
  if (!sessionPath) return;
  const requestedPath = sessionPath;
  try {
    const data = await api(`/api/files?path=${encodeURIComponent(requestedPath)}`);
    if (requestedPath !== sessionPath) return;
    $('files').replaceChildren();
    if (!data.files.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = '当前会话还没有生成文件。'; $('files').append(p); }
    for (const file of data.files) {
      const item = document.createElement('div'); item.className = 'file';
      const icon = document.createElement('span'); icon.className = 'file-icon'; icon.textContent = file.name.split('.').pop().slice(0,5).toUpperCase();
      const info = document.createElement('div'); info.className = 'file-info';
      const url = `/api/download?path=${encodeURIComponent(file.path)}`;
      const link = document.createElement('a'); link.href = url; link.textContent = file.name;
      const size = document.createElement('small'); size.textContent = `${(file.size / 1024).toFixed(1)} KB`;
      const download = document.createElement('a'); download.className = 'download'; download.href = url; download.textContent = '↓'; download.setAttribute('aria-label', `下载 ${file.name}`);
      info.append(link,size); item.append(icon,info,download); $('files').append(item);
    }
  } catch(error) { notice(error.message, true); }
}
function processEvent(payload) {
  if (payload.type === 'pong') return;
  if (payload.type !== 'monitor_event') return;
  const data = payload.data || {};
  addEvent(payload.event === 'session_created' ? '会话工作目录已准备' : payload.message || payload.event, payload.event === 'error');
  if (payload.event === 'session_created') { sessionPath = data.path || ''; sessionStorage.setItem('deepsearch-path', sessionPath); refreshFiles(); }
  if (payload.event === 'task_result') { addMessage('assistant', contentText(data.result)); refreshFiles(); }
  if (payload.event === 'error') { addMessage('error', payload.message); }
  if (payload.event === 'task_finished') { busy = false; controls(); $('task-status').textContent = '本次执行已结束'; notice('本次执行已结束，可以继续提问。'); refreshFiles(); }
}
function connect() {
  if (socket?.readyState === WebSocket.OPEN && !connectPromise) return Promise.resolve();
  if (connectPromise) return connectPromise;
  const currentGeneration = generation;
  clearTimeout(reconnectTimer);
  $('connection-status').textContent = '正在连接'; $('connection-dot').classList.remove('connected');
  connectPromise = new Promise((resolve, reject) => {
    let settled = false;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/${encodeURIComponent(threadId)}`); socket = ws;
    const timeout = setTimeout(() => { ws.close(); fail(new Error('连接超时，请确认后端已启动')); }, 10000);
    function fail(error) { if (!settled) { settled = true; clearTimeout(timeout); reject(error); } }
    ws.onmessage = event => {
      if (currentGeneration !== generation) return;
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'ready') {
          clearTimeout(timeout); settled = true;
          $('connection-status').textContent = '已连接'; $('connection-dot').classList.add('connected');
          if (payload.running !== undefined) { busy = payload.running; controls(); }
          clearInterval(heartbeat); heartbeat = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('ping'); }, 20000);
          resolve(); return;
        }
        processEvent(payload);
      } catch(error) { notice('消息解析失败：' + error.message, true); }
    };
    ws.onerror = () => fail(new Error('无法连接后端，请检查服务状态'));
    ws.onclose = () => {
      fail(new Error('连接已断开')); if (currentGeneration !== generation) return;
      clearInterval(heartbeat); $('connection-status').textContent = '连接断开'; $('connection-dot').classList.remove('connected');
      notice('连接断开，正在重连。离线期间的消息可能缺失。', true);
      reconnectTimer = setTimeout(() => connect().catch(error => notice(error.message, true)), 2500);
    };
  }).finally(() => { if (currentGeneration === generation) connectPromise = null; });
  return connectPromise;
}
$('task-form').addEventListener('submit', async event => {
  event.preventDefault(); const query = $('query').value.trim(); if (!query || busy || uploading) return;
  try {
    await connect(); if (busy) { notice('当前会话仍在执行，请等待完成。'); return; }
    busy = true; controls(); notice(''); addMessage('user', query); $('query').value = '';
    await api('/api/task', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({query, thread_id:threadId})});
    notice('任务已受理，正在等待助手回复。');
  } catch(error) { busy = false; controls(); $('query').value = query; notice(error.message, true); }
});
$('query').addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); $('task-form').requestSubmit(); } });
document.querySelectorAll('[data-query]').forEach(button => button.addEventListener('click', () => { $('query').value = button.dataset.query; $('query').focus(); }));
$('file-input').addEventListener('change', async () => {
  const files = [...$('file-input').files]; if (!files.length || busy || uploading) return;
  uploading = true; controls(); notice('正在上传文件…');
  try {
    const form = new FormData(); form.append('thread_id',threadId); files.forEach(file => form.append('files',file));
    const data = await api('/api/upload', {method:'POST', body:form});
    for (const name of data.files) if (!uploaded.includes(name)) { uploaded.push(name); const chip = document.createElement('span'); chip.className='attachment'; chip.textContent=name; $('attachments').append(chip); }
    notice(`已上传 ${data.files.length} 个文件，下一次提问将参考这些资料。`);
  } catch(error) { notice(error.message, true); }
  finally { uploading = false; controls(); $('file-input').value = ''; }
});
$('new-session').addEventListener('click', () => {
  if (busy || uploading) return;
  sessionStorage.removeItem('deepsearch-path'); sessionStorage.setItem('deepsearch-thread', crypto.randomUUID()); location.reload();
});
$('reconnect').addEventListener('click', () => connect().catch(error => notice(error.message,true)));
$('refresh-files').addEventListener('click', () => { if (!sessionPath) notice('首次执行任务后即可查看会话文件。'); else refreshFiles(); });
sessionStorage.setItem('deepsearch-thread', threadId); $('session-id').textContent = threadId; controls();
connect().catch(error => notice(error.message,true)); if (sessionPath) refreshFiles();
