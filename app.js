// 直接讀私人 repo ai-memory 的「交流」三個檔；交辦時只會改 交流/待辦.md。
// 這個檔案是公開的，不要把金鑰或任何待辦內容寫進來。
const FILES_URL = 'https://api.github.com/repos/yifanmimi/ai-memory/contents/';
const TOKEN_KEY = 'ai-office-token';
const TODO_PATH = '交流/待辦.md';
const RECENT_LOGS = 6;
const $ = selector => document.querySelector(selector);

async function readFile(path, token) {
  const response = await fetch(FILES_URL + encodeURI(path), {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json' },
  });
  if (response.status === 401) throw new Error('金鑰不對或過期了，請換一把');
  if (response.status === 403) throw new Error('GitHub 暫時不給讀，等一下再試，或檢查金鑰權限');
  if (response.status === 404) throw new Error('這把金鑰讀不到 ai-memory，請檢查有沒有選到這個 repo');
  if (!response.ok) throw new Error(`GitHub 回應錯誤（${response.status}）`);
  return (await response.text()).replaceAll('\r', '');
}

// 取出「## 標題」底下的內容，到下一個「## 」為止
function getSection(text, title) {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${title}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(line => line.startsWith('## '));
  return end < 0 ? rest : rest.slice(0, end);
}

// 待辦一行：- 事項｜負責：誰｜相關：檔案｜更新：日期｜備註（下面縮排的是交接單）
function parseTodos(lines) {
  const todos = [];
  for (const line of lines) {
    if (line.startsWith('- ')) {
      const [what, ...fields] = line.slice(2).split('｜');
      const owner = fields.find(field => field.startsWith('負責：'))?.slice(3) ?? '';
      todos.push({ what, owner, info: fields.join('　'), handoff: '' });
    } else if (line.startsWith('  ') && line.trim() && todos.length) {
      todos.at(-1).handoff += line.trim() + '\n';
    }
  }
  return todos;
}

// 日誌一行：- 日期 時間｜誰｜做了什麼｜動到哪裡
const parseLogs = lines => lines.filter(line => line.startsWith('- ')).map(line => {
  const [time, who, what, where = ''] = line.slice(2).split('｜');
  return { time, who, what, where };
});

// 留言：### 日期｜誰 → 誰，底下有「做了什麼」「要對方接手」「狀態」
function parseMessages(lines) {
  return lines.join('\n').split('\n### ').slice(1).map(block => {
    const [title, ...body] = block.trim().split('\n');
    const status = body.find(line => line.startsWith('狀態：')) ?? '';
    return { title: title.replace('｜', '　'), body: body.join('\n'), finished: status.startsWith('狀態：已完成') };
  });
}

// 文字一律用 textContent 放進去，不當成 HTML
function addText(parent, className, text) {
  if (!text) return;
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  parent.append(p);
}

function fillList(selector, items, draw, emptyText) {
  const list = $(selector);
  list.replaceChildren();
  if (!items.length) addText(list.appendChild(document.createElement('li')), 'info', emptyText);
  for (const item of items) draw(list.appendChild(document.createElement('li')), item);
}

const drawTodo = (li, todo) => {
  addText(li, 'what', todo.what);
  addText(li, 'info', todo.info);
  addText(li, 'handoff', todo.handoff);
};
// 進行中的事多一顆按鈕：複製一段話，貼給負責的 AI 就能催它做完
const drawDoing = (li, todo) => {
  drawTodo(li, todo);
  const name = todo.owner.replace(/（.*）/, '');
  const title = todo.what.split('：')[0];
  const text = `去看 ai-memory 的待辦，把你手上「${title}」這件做完。先用三句話跟我說做到哪裡、卡在哪裡、還差什麼。要改正式的東西之前先問我。做完更新待辦和工作日誌，做不完就寫清楚卡在哪裡。`;
  const button = li.appendChild(document.createElement('button'));
  button.type = 'button';
  button.className = 'nudge';
  button.textContent = `叫 ${name} 做完`;
  const result = li.appendChild(document.createElement('p'));
  result.className = 'info';
  result.role = 'status';
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      result.textContent = `已複製，打開 ${name} 貼上就會開始做。`;
    } catch {
      result.textContent = `請自己複製這段貼給 ${name}：${text}`;
    }
  });
};
const drawLog = (li, log) => {
  addText(li, 'info', `${log.time}　${log.who}`);
  addText(li, 'what', log.what);
  addText(li, 'info', log.where);
};
const drawMessage = (li, message) => {
  addText(li, 'what', message.title);
  addText(li, 'handoff', message.body);
};

function seatMember(seat, name, doing, logs) {
  const task = doing.find(todo => todo.owner.startsWith(name));
  const lastLog = logs.find(log => log.who.startsWith(name));
  const waiting = task?.owner.includes('待接手');
  $(`${seat} .state`).textContent = task ? (waiting ? '有事等他接手' : '正在做') : (lastLog ? `手上沒事，上次是 ${lastLog.time}` : '剛加入，還沒有紀錄');
  $(`${seat} .said`).textContent = task?.what ?? lastLog?.what ?? '';
}

// Safari 還不支援 closedby，自己補「點視窗外面就關閉」
if (!('closedBy' in HTMLDialogElement.prototype)) {
  $('#member').addEventListener('click', event => {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) event.currentTarget.close();
  });
}

// 目前讀到的資料，點貓的時候會用到
let doing = [];
let logs = [];

function showOffice(todoText, boardText, logText) {
  const waiting = parseTodos(getSection(todoText, '等懿凡'));
  const open = parseTodos(getSection(todoText, '待認領'));
  const done = parseTodos(getSection(todoText, '已完成'));
  const messages = parseMessages(['', ...getSection(boardText, '留言')]);
  const pending = messages.filter(message => !message.finished);
  doing = parseTodos(getSection(todoText, '進行中'));
  logs = parseLogs(getSection(logText, '紀錄'));

  const now = new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  $('#sync').textContent = `${now} 讀取的最新資料`;
  $('#seat-boss .said').textContent = waiting.length ? `有 ${waiting.length} 件事等你決定` : '目前沒有事要你決定';
  seatMember('#seat-claude', 'Claude', doing, logs);
  seatMember('#seat-anti', 'Antigravity', doing, logs);
  seatMember('#seat-muse', 'Muse', doing, logs);

  $('#sign').replaceChildren();
  for (const [count, label, target] of [[doing.length, '進行中', '#doing'], [open.length, '待認領', '#open'], [pending.length, '待回留言', '#board']]) {
    const item = $('#sign').appendChild(document.createElement('a'));
    item.href = target;
    item.appendChild(document.createElement('b')).textContent = count;
    item.appendChild(document.createElement('span')).textContent = label;
  }
  $('#tab-waiting').textContent = waiting.length;
  $('#tab-doing').textContent = doing.length;
  $('#tab-board').textContent = pending.length;
  $('#tab-log').textContent = logs.length;

  fillList('#waiting ul', waiting, drawTodo, '目前沒有');
  fillList('#doing ul', doing, drawDoing, '目前沒有');
  fillList('#open ul', open, drawTodo, '目前沒有');
  fillList('#board > ul', pending, drawMessage, '目前沒有，都處理完了');
  fillList('#board details ul', messages.filter(message => message.finished), drawMessage, '目前沒有');
  fillList('#log > ul', logs.slice(0, RECENT_LOGS), drawLog, '目前沒有');
  fillList('#log details ul', logs.slice(RECENT_LOGS), drawLog, '目前沒有');
  fillList('#done ul', done, drawTodo, '目前沒有');
}

function setLoggedIn(loggedIn) {
  $('#login').hidden = loggedIn;
  $('main').hidden = !loggedIn;
  $('.tabs').hidden = !loggedIn;
  for (const seat of document.querySelectorAll('.open, .more')) seat.hidden = !loggedIn;
}

async function openOffice(token) {
  $('#sync').textContent = '讀取中⋯⋯';
  const files = await Promise.all([TODO_PATH, '交流/留言板.md', '交流/工作日誌.md'].map(path => readFile(path, token)));
  showOffice(...files);
  setLoggedIn(true);
}

// 點貓：打開那位同事手上的事和做過的事
for (const button of document.querySelectorAll('[data-member]')) {
  button.addEventListener('click', () => {
    const name = button.dataset.member;
    $('#member-name').textContent = name;
    fillList('#member-doing', doing.filter(todo => todo.owner.startsWith(name)), drawDoing, '目前沒有');
    fillList('#member-logs', logs.filter(log => log.who.startsWith(name)), drawLog, '還沒有紀錄');
    $('#member').showModal();
    $('#member').scrollTop = 0;
  });
}

$('#login').addEventListener('submit', async event => {
  event.preventDefault();
  const token = $('#token').value.trim();
  $('#login-error').textContent = '';
  try {
    await openOffice(token);
    localStorage.setItem(TOKEN_KEY, token);
    $('#token').value = '';
  } catch (error) {
    $('#sync').textContent = '請先登入';
    $('#login-error').textContent = error.message;
  }
});

// ---- 交辦：在待辦的「進行中」最上面加一行「誰（待接手）」 ----

// GitHub 傳檔案用 base64，中文要先轉成 UTF-8
const toBase64 = text => btoa(Array.from(new TextEncoder().encode(text), byte => String.fromCharCode(byte)).join(''));
const fromBase64 = base64 => new TextDecoder().decode(Uint8Array.from(atob(base64.replaceAll('\n', '')), char => char.charCodeAt(0)));

// 待辦用「｜」分欄、一件事一行，輸入的換行和「｜」要換掉
const oneLine = text => text.trim().replace(/\s*\n+\s*/g, '；').replaceAll('｜', '／');

function makeTodo(who, what, permission) {
  const today = new Date().toLocaleDateString('sv-SE'); // 2026-12-23 這種格式
  const owner = who === 'Muse' ? 'Claude' : who;
  const task = who === 'Muse' ? `寫 FB 貼文草稿，放進 muse-desk 等懿凡看：${what}` : what;
  return `- ${task}｜負責：${owner}（待接手）｜相關：網頁交辦｜更新：${today}\n  - 權限：${permission}`;
}

async function saveTodo(todo, token) {
  const url = FILES_URL + encodeURI(TODO_PATH);
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  // 剛好有 AI 也在改待辦時 GitHub 會回 409，重讀最新版再加一次，不會蓋掉別人寫的
  for (let attempt = 1; attempt <= 3; attempt++) {
    const current = await fetch(url, { cache: 'no-store', headers });
    if (!current.ok) throw new Error(`讀不到待辦（${current.status}）`);
    const { sha, content } = await current.json();
    const text = fromBase64(content);
    if (!/^## 進行中\r?$/m.test(text)) throw new Error('待辦裡找不到「進行中」這一段，沒有寫入');
    const response = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ message: '網頁交辦：待辦新增一件', content: toBase64(text.replace(/^## 進行中\r?$/m, line => `${line}\n${todo}`)), sha }),
    });
    if (response.ok) return;
    if (response.status === 403 || response.status === 404) throw new Error('這把金鑰只能讀。請到 GitHub 把它的 Contents 改成 Read and write');
    if (response.status !== 409) throw new Error(`GitHub 沒有收下（${response.status}）`);
  }
  throw new Error('待辦一直有人在改，請等一下再按一次');
}

let callText = '';

$('#assign').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type=submit]');
  const { who, what, permission } = Object.fromEntries(new FormData(form));
  const token = localStorage.getItem(TOKEN_KEY);
  if (!oneLine(what)) {
    $('#assign-result').textContent = '還沒寫要做什麼';
    $('#assign-what').focus();
    return;
  }
  button.disabled = true;
  $('#assign-copy').hidden = true;
  $('#assign-result').textContent = '送出中⋯⋯';
  try {
    await saveTodo(makeTodo(who, oneLine(what), permission), token);
    const owner = who === 'Muse' ? 'Claude' : who;
    callText = `去看 ai-memory 的待辦，「進行中」有寫給 ${owner}（待接手）的就接手。`;
    form.reset();
    $('#assign-result').textContent = `已經寫進待辦。${owner} 不會自己醒來，複製下面這句貼給它，它才會開始做。`;
    $('#assign-copy').textContent = '複製叫人的話';
    $('#assign-copy').hidden = false;
    refresh();
  } catch (error) {
    $('#assign-result').textContent = `沒有交辦成功：${error.message}`;
  } finally {
    button.disabled = false;
  }
});

$('#assign-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(callText);
    $('#assign-copy').textContent = '已複製';
  } catch {
    $('#assign-result').textContent = callText;
  }
});

$('#logout').addEventListener('click', () => {
  localStorage.removeItem(TOKEN_KEY);
  location.reload();
});

// 已經登入過就直接讀；失敗時留在登入畫面說明原因
async function refresh() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  try {
    await openOffice(token);
  } catch (error) {
    $('#sync').textContent = `沒有更新成功：${error.message}`;
    if ($('main').hidden) $('#login-error').textContent = error.message;
  }
}

setLoggedIn(false);
refresh();
// 從別的 App 切回來時，重新讀一次
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
