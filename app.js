// 直接讀私人 repo ai-memory 的「交流」三個檔；交辦時只會改 交流/待辦.md。
// 這個檔案是公開的，不要把金鑰或任何待辦內容寫進來。
const FILES_URL = 'https://api.github.com/repos/yifanmimi/ai-memory/contents/';
const TOKEN_KEY = 'ai-office-token';
const TODO_PATH = '交流/待辦.md';
const RECENT_LOGS = 6;

// 阿吉以前叫 Antigravity：待辦、日誌和自動叫醒程式都還寫 Antigravity，所以比對兩個都算，畫面上顯示阿吉
const OLD_NAMES = { '阿吉': ['Antigravity'] };
const isMember = (text, name) => [name, ...(OLD_NAMES[name] ?? [])].some(n => text.startsWith(n));
const shownName = name => (name === 'Antigravity' ? '阿吉' : name);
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
      todos.push({ what, owner, info: fields.join('　'), handoff: '', raw: line });
    } else if (line.startsWith('  ') && line.trim() && todos.length) {
      todos.at(-1).handoff += line.trim() + '\n';
      todos.at(-1).raw += '\n' + line;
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
function addButton(li, text) {
  const button = li.appendChild(document.createElement('button'));
  button.type = 'button';
  button.className = 'nudge';
  button.textContent = text;
  const result = li.appendChild(document.createElement('p'));
  result.className = 'info';
  result.role = 'status';
  return { button, result };
}

// 進行中的事：按了就在待辦標上「（待接手）」，辦公室電腦上的程式看到就會叫醒那位 AI
const drawDoing = (li, todo) => {
  drawTodo(li, todo);
  const name = todo.owner.replace(/（.*）/, '');
  if (todo.owner.includes('待接手')) {
    addText(li, 'info', `已經叫了，辦公室電腦開著的話，幾分鐘內 ${shownName(name)} 會接手。`);
    return;
  }
  if (todo.owner.includes('決定已寫')) {
    const { button, result } = addButton(li, `複製叫 ${shownName(name)} 動手的話`);
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(decidedText(todo));
        result.textContent = `已複製，貼給 ${shownName(name)} 它就會開始做。`;
      } catch {
        result.textContent = decidedText(todo);
      }
    });
    return;
  }
  const { button, result } = addButton(li, `叫 ${shownName(name)} 查一下`);
  button.addEventListener('click', async () => {
    button.disabled = true;
    result.textContent = '送出中⋯⋯';
    try {
      await changeTodo(text => {
        const oldLine = text.split('\n').find(line => line.startsWith(`- ${todo.what}｜`) && line.includes(`｜負責：${todo.owner}`));
        if (!oldLine) throw new Error('待辦裡找不到這件事，可能剛被改過，請重新整理');
        return text.replace(oldLine, () => oldLine.replace(`｜負責：${todo.owner}`, `｜負責：${name}（待接手）`));
      }, '網頁：叫 AI 接手一件待辦');
      result.textContent = `已經叫了，辦公室電腦開著的話，幾分鐘內 ${shownName(name)} 會接手。查完會放進「等你拍板」。`;
    } catch (error) {
      result.textContent = `沒有叫成功：${error.message}`;
      button.disabled = false;
    }
  });
};

// 等你拍板的事：打開視窗看報告、寫決定
let deciding = null;
const decidedText = todo => `去看 ai-memory 的待辦「進行中」，「${todo.what.split('：')[0]}」這件我寫了決定，請照決定做完，做完更新待辦和工作日誌。`;

const drawWaiting = (li, todo) => {
  drawTodo(li, todo);
  const path = todo.info.match(/交流\/報告\/[^\s｜]+\.md/)?.[0];
  const { button } = addButton(li, path ? '看報告、寫決定' : '寫決定');
  button.addEventListener('click', async () => {
    if (deciding?.raw !== todo.raw) $('#decide').reset();
    deciding = todo;
    $('#report-title').textContent = path ? '報告' : '寫決定';
    $('#report-text').textContent = path ? '讀取中⋯⋯' : todo.what;
    $('#decide').hidden = false;
    $('#decide-result').textContent = '';
    $('#decide-copy').hidden = true;
    $('#report').showModal();
    $('#report').scrollTop = 0;
    if (!path) return;
    try {
      $('#report-text').textContent = await readFile(path, localStorage.getItem(TOKEN_KEY));
    } catch (error) {
      $('#report-text').textContent = `讀不到報告：${error.message}`;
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

// 今天有動靜才算「正在做」，小貓會打電腦；放著好幾天的只說還沒做完
function seatMember(seat, name, doing, logs) {
  const mine = doing.filter(todo => isMember(todo.owner, name));
  const waiting = mine.find(todo => todo.owner.includes('待接手'));
  const today = new Date().toLocaleDateString('sv-SE'); // 2026-12-23 這種格式
  const decided = mine.find(todo => todo.owner.includes('決定已寫'));
  const working = mine.find(todo => !todo.owner.includes('（') && todo.info.includes(`更新：${today}`));
  const task = working ?? waiting ?? decided ?? mine[0];
  const lastLog = logs.find(log => isMember(log.who, name));

  let state = lastLog ? `手上沒事，上次是 ${lastLog.time}` : '剛加入，還沒有紀錄';
  if (working) state = '正在做';
  else if (waiting) state = '有事等他接手';
  else if (decided) state = '有決定了，等你叫他動手';
  else if (task) state = `還沒做完，${task.info.match(/更新：([\d-]+)/)?.[1] ?? '之前'} 後沒更新`;

  $(seat).classList.toggle('working', Boolean(working));
  $(`${seat} .state`).textContent = state;
  $(`${seat} .said`).textContent = task?.what ?? lastLog?.what ?? '';
}

// Safari 還不支援 closedby，自己補「點視窗外面就關閉」
if (!('closedBy' in HTMLDialogElement.prototype)) {
  for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', event => {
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
  seatMember('#seat-anti', '阿吉', doing, logs);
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

  fillList('#waiting ul', waiting, drawWaiting, '目前沒有');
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
  if ($('main').hidden) $('#sync').textContent = '讀取中⋯⋯';
  const files = await Promise.all([TODO_PATH, '交流/留言板.md', '交流/工作日誌.md'].map(path => readFile(path, token)));
  showOffice(...files);
  setLoggedIn(true);
}

// 點貓：打開那位同事手上的事和做過的事
for (const button of document.querySelectorAll('[data-member]')) {
  button.addEventListener('click', () => {
    const name = button.dataset.member;
    $('#member-name').textContent = name;
    fillList('#member-doing', doing.filter(todo => isMember(todo.owner, name)), drawDoing, '目前沒有');
    fillList('#member-logs', logs.filter(log => isMember(log.who, name)), drawLog, '還沒有紀錄');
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

async function changeTodo(change, message) {
  const token = localStorage.getItem(TOKEN_KEY);
  const url = FILES_URL + encodeURI(TODO_PATH);
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  // 剛好有 AI 也在改待辦時 GitHub 會回 409，重讀最新版再加一次，不會蓋掉別人寫的
  for (let attempt = 1; attempt <= 3; attempt++) {
    const current = await fetch(url, { cache: 'no-store', headers });
    if (!current.ok) throw new Error(`讀不到待辦（${current.status}）`);
    const { sha, content } = await current.json();
    const text = fromBase64(content);
    const response = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ message, content: toBase64(change(text)), sha }),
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
  if (!oneLine(what)) {
    $('#assign-result').textContent = '還沒寫要做什麼';
    $('#assign-what').focus();
    return;
  }
  button.disabled = true;
  $('#assign-copy').hidden = true;
  $('#assign-result').textContent = '送出中⋯⋯';
  try {
    await changeTodo(text => {
      if (!/^## 進行中\r?$/m.test(text)) throw new Error('待辦裡找不到「進行中」這一段，沒有寫入');
      return text.replace(/^## 進行中\r?$/m, line => `${line}\n${makeTodo(who, oneLine(what), permission)}`);
    }, '網頁交辦：待辦新增一件');
    const owner = who === 'Muse' ? 'Claude' : who;
    callText = `去看 ai-memory 的待辦，「進行中」有寫給 ${owner}（待接手）的就接手。`;
    form.reset();
    $('#assign-result').textContent = `已經寫進待辦。辦公室電腦開著的話，幾分鐘內 ${owner} 會接手，先查原因、寫報告。電腦沒開，就複製下面這句自己貼給它。`;
    $('#assign-copy').textContent = '複製叫人的話';
    $('#assign-copy').hidden = false;
    refresh();
  } catch (error) {
    $('#assign-result').textContent = `沒有交辦成功：${error.message}`;
  } finally {
    button.disabled = false;
  }
});

// 寫決定：把那件事從「等懿凡」搬到「進行中」，決定寫在底下
$('#decide').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type=submit]');
  const { decision, next, who } = Object.fromEntries(new FormData(form));
  const todo = deciding;
  if (!oneLine(decision)) {
    $('#decide-result').textContent = '還沒寫決定';
    $('#decide-text').focus();
    return;
  }
  button.disabled = true;
  $('#decide-result').textContent = '送出中⋯⋯';
  try {
    await changeTodo(text => {
      if (!text.includes(`${todo.raw}\n`)) throw new Error('待辦裡找不到這件事，可能剛被改過，請關掉重新整理');
      const today = new Date().toLocaleDateString('sv-SE');
      const moved = todo.raw
        .replace(`｜負責：${todo.owner}`, () => `｜負責：${who}${next === '再查' ? '（待接手）' : '（決定已寫）'}`)
        .replace(/｜更新：[\d-]+/, `｜更新：${today}`);
      const permission = next === '再查' ? '只查原因寫報告' : '照決定去做';
      return text
        .replace(`${todo.raw}\n`, '')
        .replace(/^## 進行中$/m, line => `${line}\n${moved}\n  - 懿凡的決定（${today}）：${oneLine(decision)}\n  - 權限：${permission}`);
    }, '網頁：懿凡寫下決定');
    form.hidden = true;
    form.reset();
    if (next === '再查') {
      $('#decide-result').textContent = `收到。辦公室電腦開著的話，幾分鐘內 ${shownName(who)} 會接著查。`;
    } else {
      callText = decidedText(todo);
      $('#decide-result').textContent = `決定記下來了。真的要動手改，還要你把下面這句貼給 ${shownName(who)}，它才會開始做。`;
      $('#decide-copy').textContent = '複製叫人的話';
      $('#decide-copy').hidden = false;
    }
    refresh();
  } catch (error) {
    $('#decide-result').textContent = `沒有送出：${error.message}`;
  } finally {
    button.disabled = false;
  }
});

$('#decide-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(callText);
    $('#decide-copy').textContent = '已複製';
  } catch {
    $('#decide-result').textContent = callText;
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

// 小貓一直動會分心的話，可以先停住
$('#rest').addEventListener('click', event => {
  const resting = $('.room').classList.toggle('resting');
  event.currentTarget.textContent = resting ? '讓小貓繼續動' : '讓小貓停一下';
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
// 開著的時候每分鐘讀一次，才看得到誰開始做、誰做完了
setInterval(() => {
  if (!document.hidden) refresh();
}, 60_000);
