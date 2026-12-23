// 直接讀私人 repo ai-memory 的「交流」三個檔，只讀不寫。
// 這個檔案是公開的，不要把金鑰或任何待辦內容寫進來。
const FILES_URL = 'https://api.github.com/repos/yifanmimi/ai-memory/contents/';
const TOKEN_KEY = 'ai-office-token';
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
  fillList('#doing ul', doing, drawTodo, '目前沒有');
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
  const files = await Promise.all(['交流/待辦.md', '交流/留言板.md', '交流/工作日誌.md'].map(path => readFile(path, token)));
  showOffice(...files);
  setLoggedIn(true);
}

// 點貓：打開那位同事手上的事和做過的事
for (const button of document.querySelectorAll('[data-member]')) {
  button.addEventListener('click', () => {
    const name = button.dataset.member;
    $('#member-name').textContent = name;
    fillList('#member-doing', doing.filter(todo => todo.owner.startsWith(name)), drawTodo, '目前沒有');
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
