// yuketang-answerking 核心逻辑模拟测试（无需浏览器）
// 运行：node test/test-core.mjs
// 模拟课堂和 AI 接口，验证题目识别、答案校验及自动提交。

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

// ---------- 沙箱桩 ----------

const controls = {};
class FakeElement {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.style = {}; this.dataset = {};
    this.className = ''; this.textContent = ''; this.innerHTML = ''; this.title = '';
    this.src = ''; this.value = ''; this.type = ''; this.id = '';
    this.listeners = {};
  }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  attachShadow() { return new FakeElement('#shadow'); }
  // 模拟 innerHTML 重建滚动区域，以便检查设置刷新后的位置。
  set innerHTML(html) {
    this.html = html;
    this.panelBody = html.includes('<div class="body">') ? { scrollTop: 0 } : null;
  }
  get innerHTML() { return this.html; }
  querySelector(selector) { return selector === '.body' ? this.panelBody : null; }
  querySelectorAll(selector) {
    if (selector === '[data-act]' && this.innerHTML.includes('data-act="settings"')) {
      controls.settings = new FakeElement('button');
      controls.settings.dataset.act = 'settings';
      return [controls.settings];
    }
    if (selector === '[data-act]' && this.innerHTML.includes('data-act="fetch-models"')) {
      controls.fetchModels = new FakeElement('button');
      controls.fetchModels.dataset.act = 'fetch-models';
      controls.back = new FakeElement('button');
      controls.back.dataset.act = 'back';
      return [controls.fetchModels, controls.back];
    }
    if (selector === '[data-act]' && this.innerHTML.includes('data-act="back"')) {
      controls.back = new FakeElement('button');
      controls.back.dataset.act = 'back';
      return [controls.back];
    }
    if (selector === '[data-q]') {
      // 模拟点击最近题目, 从面板实际渲染的内容检查提交提示。
      controls.questionPanel = this;
      controls.questions = [...this.innerHTML.matchAll(/data-q="([^"]+)"/g)].map(([, id]) => {
        const question = new FakeElement('div');
        question.dataset.q = id;
        return question;
      });
      return controls.questions;
    }
    if (selector === 'input[data-k], select[data-k], textarea[data-k]' && this.innerHTML.includes('data-k="autoSubmit"')) {
      controls.autoSubmit = new FakeElement('input');
      controls.autoSubmit.dataset.k = 'autoSubmit';
      controls.autoSubmit.type = 'checkbox';
      controls.autoSubmit.checked = /data-k="autoSubmit" checked\b/.test(this.innerHTML);
      controls.provider = new FakeElement('select');
      controls.provider.dataset.k = 'provider';
      controls.settingsBody = this.panelBody;
      controls.settingsHTML = this.innerHTML;
      return [controls.autoSubmit, controls.provider];
    }
    return [];
  }
}

const fixtureSettings = {
  paused: false,
  sound: true, desktop: true, titleFlash: false,   // 关闭标题闪烁，避免测试进程被定时器拖住
  provider: 'bigmodel',
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  apiKey: 'test-key',
  textModel: 'glm-4.5v',
  customPrompt: '这是用于验证本地设置的模拟指令。',
  autoAsk: true, debug: false,
};

const calls = { notifications: [], chat: [], answers: [], menu: {} };
let aiReply = ' 答案：B\n理由：自测通过\n';
let answerCode = 0;
const sandbox = {};
sandbox.window = sandbox;
sandbox.unsafeWindow = sandbox;
sandbox.self = sandbox;
sandbox.console = console;
sandbox.setTimeout = setTimeout;
sandbox.clearTimeout = clearTimeout;
sandbox.setInterval = setInterval;
sandbox.clearInterval = clearInterval;
sandbox.URL = URL;
sandbox.location = {
  pathname: '/lesson/fullscreen/v3/12345',
  origin: 'https://test.yuketang.cn',
  host: 'test.yuketang.cn',
  href: 'https://test.yuketang.cn/lesson/fullscreen/v3/12345',
};
sandbox.navigator = {};
sandbox.document = Object.assign(new FakeElement('#document'), {
  readyState: 'complete',
  body: new FakeElement('body'),
  documentElement: new FakeElement('html'),
  title: '',
  createElement: (tag) => new FakeElement(tag),
});
sandbox.XMLHttpRequest = class FakeXHR {
  open(method, url) { this.method = method; this.url = url; this.headers = {}; }
  setRequestHeader(name, value) { this.headers[name] = value; }
  send(body) {
    assert.strictEqual(this.url, 'https://test.yuketang.cn/api/v3/lesson/problem/answer');
    calls.answers.push({ body: JSON.parse(body), headers: this.headers });
    this.status = 200;
    this.responseText = JSON.stringify({ code: answerCode });
    this.onload?.();
  }
};
// 用不同的测试凭据区分课堂提交和 AI 请求。
sandbox.localStorage = { getItem: key => key === 'Authorization' ? 'classroom-token' : null };
sandbox.addEventListener = () => {};
sandbox.fetch = async () => { throw new Error('test 环境不应发起网络请求'); };
sandbox.WebSocket = class FakeWS {
  constructor(url) { this.url = url; this.listeners = {}; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  receive(message, isTrusted = true) {
    this.listeners.message({ data: JSON.stringify(message), isTrusted });
  }
};
sandbox.GM_getValue = (k, d) => (k === 'yuketangLite.settings' ? JSON.stringify(fixtureSettings) : d);
sandbox.GM_setValue = () => {};
sandbox.GM_setClipboard = () => {};
sandbox.GM_notification = (d) => { calls.notifications.push(d); };
sandbox.GM_registerMenuCommand = (name, callback) => { calls.menu[name] = callback; };
sandbox.GM_xmlhttpRequest = (opts) => {
  const url = String(opts.url || '');
  setTimeout(() => {
    if (url.includes('/chat/completions')) {
      calls.chat.push(JSON.parse(opts.data));
      opts.onload({ status: 200, responseText: JSON.stringify({
        choices: [{ message: { content: aiReply } }],
      }) });
    } else if (/\/models$/.test(url)) {
      opts.onload({ status: 200, responseText: JSON.stringify({
        data: [{ id: 'glm-5.3-flash' }, { id: 'glm-4.5v' }, { id: 'glm-4-flash' }],
      }) });
    } else {
      opts.onload({ status: 404, responseText: '{}' });
    }
  }, 5);
};

vm.createContext(sandbox);
const src = readFileSync(new URL('../yuketang-answerking.user.js', import.meta.url), 'utf8');
assert.ok(!src.includes('AI（OpenAI 兼容接口）'), '设置标题不应使用括号式开发说明');
assert.ok(!src.includes('API key（仅保存在本地）'), 'API key 标签应保持简洁');
assert.match(src, /provider:\s*'',/, '新安装不应预选 AI 服务商');
assert.match(src, /textModel:\s*'',/, '新安装不应预填模型');
// GitHub 安装版应从本项目获取新版本，原脚本标识用于延续已安装版本的设置。
const releaseURL = 'https://raw.githubusercontent.com/dakangaa/yuketang-answerking/main/yuketang-answerking.user.js';
for (const key of ['updateURL', 'downloadURL']) {
  assert.strictEqual(src.match(new RegExp(`^// @${key}[ \\t]+(\\S+)$`, 'm'))?.[1], releaseURL);
}
assert.match(src, /^\/\/ @namespace[ \t]+yuketang-answerking\.local$/m);
vm.runInContext(src, sandbox, { filename: 'yuketang-answerking.user.js' });

const yuketang = sandbox.unsafeWindow.__yuketangAnswerking;
assert.ok(yuketang, '__yuketangAnswerking 调试句柄应已挂载');
assert.match(src, new RegExp('^// @version\\s+' + yuketang.version.replaceAll('.', '\\.') + '$', 'm'));

// ---------- 测试数据 ----------

const PRES_URL = 'https://test.yuketang.cn/api/v3/lesson/presentation/fetch?presentation_id=888';
const PRES_DATA = {
  data: {
    slides: [
      { id: 's1', imgs: [{ url: 'https://img.yuketang.cn/slide1.jpg' }], shapes: [{ text: '1+1=?' }], problem: [{ problemId: 'p1', problemType: 1 }] },
      { id: 's2', shapes: [{ text: '第二页，无图' }] },
    ],
  },
};

const results = [];
function check(name, fn) {
  try { fn(); results.push(`✅ ${name}`); }
  catch (e) { results.push(`❌ ${name}: ${e.message}`); process.exitCode = 1; }
}

// 1. 课件摄取与索引
yuketang.Presentations.ingest(PRES_DATA, PRES_URL);
check('课件 id 识别', () => assert.strictEqual(yuketang.session.presentationId, '888'));
check('课件题目内容查找', () => {
  const hit = yuketang.Presentations.lookup('p1');
  assert.ok(hit, '应能找到 p1');
  assert.ok(hit.text.includes('1+1=?'), '应提取到幻灯片文本');
  assert.strictEqual(hit.images.length, 1, '应提取到 1 张图片');
  assert.ok(hit.images[0].includes('slide1.jpg'));
});
check('课件里的历史题不触发提醒', () => {
  assert.strictEqual(yuketang.session.order.length, 0, '摄取课件不应产生提醒');
});

// 2. 实时推题 → 捕获 + 提醒 + AI
yuketang.onWSFrame('wss://test/ws', JSON.stringify({ op: 'sendproblem', problem: { problemId: 'p1', problemType: 1 } }));
check('实时推题已捕获', () => {
  assert.ok(yuketang.session.order.includes('p1'), '应记录 p1');
  const r = yuketang.session.problems.get('p1');
  assert.strictEqual(r.typeText, '单选题');
  assert.ok(r.content.text.includes('1+1=?'), '题目文本应来自课件');
  assert.strictEqual(r.content.images.length, 1, '题图应来自课件');
});
check('桌面通知已发送', () => {
  assert.ok(calls.notifications.length >= 1, '应调用 GM_notification');
  assert.ok(calls.notifications[0].title.includes('雨课堂新题'));
});

// 等 AI 返回
async function waitAI(id, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = yuketang.session.problems.get(id);
    if (r && (r.aiState === 'done' || r.aiState === 'error')) return r;
    await new Promise(res => setTimeout(res, 30));
  }
  return yuketang.session.problems.get(id);
}
const rec1 = await waitAI('p1');
check('AI 调用单模型并完整保留回复原文', () => {
  assert.strictEqual(rec1.aiState, 'done', `aiState=${rec1.aiState} err=${rec1.aiError}`);
  assert.strictEqual(rec1.aiAnswer, ' 答案：B\n理由：自测通过\n');
  const last = calls.chat[calls.chat.length - 1];
  assert.strictEqual(last.model, 'glm-4.5v', '应使用设置的单一模型');
  assert.ok(last.messages[0].content.some(c => c.type === 'image_url'), '消息应包含图片');
  assert.ok(last.messages[0].content[0].text.includes(fixtureSettings.customPrompt), '请求应包含本地自定义提示词');
});

// 3. 去重与基线
yuketang.onWSFrame('wss://test/ws', JSON.stringify({ op: 'sendproblem', problem: { problemId: 'p1', problemType: 1 } }));
check('同一题不重复提醒', () => {
  assert.strictEqual(yuketang.session.order.filter(x => x === 'p1').length, 1);
});
yuketang.onWSFrame('wss://test/ws', JSON.stringify({ type: 'syncproblem', data: { unlockedproblem: [{ problemId: 'p9', problemType: 2 }, { problemId: 'p10', problemType: 3 }] } }));
yuketang.onWSFrame('wss://test/ws', JSON.stringify({ op: 'sendproblem', problem: { problemId: 'p9', problemType: 2 } }));
check('初始同步的题目按基线处理', () => {
  assert.ok(!yuketang.session.order.includes('p9'), '同步题不应提醒');
  assert.ok(!yuketang.session.order.includes('p10'), '同步题不应提醒');
});
yuketang.onWSFrame('wss://test/ws', JSON.stringify({ op: 'publishproblem', problem: { problemId: 'p11', problemType: 2 } }));
check('新推题正常提醒', () => {
  assert.ok(yuketang.session.order.includes('p11'));
  assert.strictEqual(yuketang.session.problems.get('p11').typeText, '多选题');
});

// 4. 题型名称映射
check('typeLabel 映射', () => {
  assert.strictEqual(yuketang.typeLabel(1), '单选题');
  assert.strictEqual(yuketang.typeLabel('judge'), '判断题');
});

// 5. 模拟默认提交和课堂设置。
const lessonSocket = new sandbox.WebSocket('wss://test.yuketang.cn/wsapp/');
const options = [
  { key: 'A', value: '设计、开发' }, { key: 'B', value: '诊断 Diagnosing' },
  { key: 'C', value: '部署 Deploy' }, { key: 'D', value: '决策 Decide' },
];
await waitAI('p11');
const problems = Array.from({ length: 19 }, (_, index) => {
  const problemId = 100 + index;
  const problemType = { 102: 2, 103: 5, 113: 4, 116: 2, 117: 2, 118: 5 }[problemId] ?? 1;
  const problem = { problemId, problemType, body: 'IDEAL 模型中的 D 代表什么？' };
  if (problemType === 1 || problemType === 2) {
    problem.options = { 112: [], 117: options.slice(0, 1) }[problemId] ?? options;
  }
  return { id: 'slide-' + problemId, shapes: [{ text: '诊断 Diagnosing' }], problem };
});
yuketang.Presentations.ingest({ data: { slides: problems } }, PRES_URL);
function unlock(id, overrides = {}, trusted = true) {
  const event = { op: 'unlockproblem', problem: { prob: id, pres: 888, type: 'problem', dt: Date.now(), limit: 60, ...overrides } };
  lessonSocket.receive(event, trusted);
  return event;
}
aiReply = '[B]诊断 Diagnosing\n理由：D 代表诊断。';
const firstUnlock = unlock(101);
const single = await waitAI('101');
check('默认自动提交，课件补齐单选题型和字母', () => {
  assert.strictEqual(single.typeText, '单选题');
  assert.strictEqual(single.aiAnswer, aiReply);
  assert.strictEqual(single.submitStatus, '答案已提交');
  assert.match(calls.chat.at(-1).messages[0].content, /B\. 诊断 Diagnosing/);
  assert.match(calls.chat.at(-1).messages[0].content, /半角左方括号 \[.*半角右方括号 \].*左右方括号都必须原样输出/);
  assert.match(calls.chat.at(-1).messages[0].content, /\[A\] 设计、\[C\] 部署/);
  assert.doesNotMatch(calls.chat.at(-1).messages[0].content, /[{}]/);
  assert.deepStrictEqual(calls.answers[0].body.result, ['B']);
  assert.strictEqual(calls.answers[0].headers.Authorization, 'Bearer classroom-token');
});
lessonSocket.receive(firstUnlock);
check('重复解锁不会重复提交', () => assert.strictEqual(calls.answers.length, 1));

calls.menu['打开助手面板']();
controls.settings.listeners.click({ stopPropagation() {} });
check('课堂设置默认勾选自动提交', () => assert.strictEqual(controls.autoSubmit.checked, true));
check('自动提交设置说明随机选择规则', () => {
  assert.match(controls.settingsHTML, /本课堂自动提交 AI 答案[\s\S]*选择题未识别到答案时，则随机选择/);
});
controls.settingsBody.scrollTop = 120;
controls.provider.value = 'bigmodel';
controls.provider.listeners.change();
check('保存接口服务后保留设置滚动位置', () => assert.strictEqual(controls.settingsBody.scrollTop, 120));
controls.fetchModels.listeners.click({ stopPropagation() {} });
check('开始获取模型列表时保留设置滚动位置', () => assert.strictEqual(controls.settingsBody.scrollTop, 120));
await new Promise(resolve => setTimeout(resolve, 30));
check('模型列表返回时保留设置滚动位置', () => assert.strictEqual(controls.settingsBody.scrollTop, 120));

controls.autoSubmit.checked = false;
controls.autoSubmit.listeners.change();
unlock(100);
await waitAI('100');
check('取消勾选后，当前课堂只显示 AI 答案', () => assert.strictEqual(calls.answers.length, 1));
controls.autoSubmit.checked = true;
controls.autoSubmit.listeners.change();

aiReply = '[A] 设计、开发、[C] 部署 Deploy\n理由：选择两项。';
unlock(102);
await waitAI('102');
check('多选按顿号分隔, 保留选项原文中的顿号', () => {
  assert.deepStrictEqual(calls.answers[1].body.result, ['A', 'C']);
});

aiReply = '[] 第一行 {示例}\n第二行\n理由：简答测试。';
unlock(103);
await waitAI('103');
check('简答保留换行和花括号，只提交正文', () => {
  assert.deepStrictEqual(calls.answers[2].body.result, { content: '第一行 {示例}\n第二行', pics: [] });
});

const skipped = [
  [104, '[C] 诊断 Diagnosing', {}, '选项字母与原文冲突'],
  [106, '[B]', {}, '选择题缺少选项原文'],
  [107, '[B] 诊断 Diagnosing', { dt: Date.now() - 2000, limit: 1 }, '已超过答题时限'],
  [112, '[]', {}, '课件缺少选项编号'],
  [113, '[] 填空内容', {}, '填空题'],
  [117, '[]', {}, '多选题可用选项不足'],
  [118, '没有识别到简答正文', {}, '简答题缺少正文标记'],
];
for (const [id, reply, timing, description] of skipped) {
  aiReply = reply;
  unlock(id, timing);
  const record = await waitAI(String(id));
  check(description + '时跳过提交', () => {
    assert.match(record.submitStatus, /^已跳过自动提交/);
    assert.strictEqual(calls.answers.length, 3);
  });
}

aiReply = '[B] 诊断 Diagnosing';
unlock(108, {}, false);
await waitAI('108');
check('页面模拟消息不触发自动提交', () => assert.strictEqual(calls.answers.length, 3));

unlock(109);
const manual = new sandbox.XMLHttpRequest();
manual.open('POST', 'https://test.yuketang.cn/api/v3/lesson/problem/answer');
manual.send(JSON.stringify({ problemId: 109, result: ['B'] }));
const alreadyAnswered = await waitAI('109');
check('手动作答后跳过自动提交', () => {
  assert.match(alreadyAnswered.submitStatus, /已有作答/);
  assert.strictEqual(calls.answers.length, 4);
});

unlock(110);
sandbox.location.pathname = '/lesson/fullscreen/v3/54321';
await waitAI('110');
check('切换课堂后丢弃正在识别的答案', () => assert.strictEqual(calls.answers.length, 4));
sandbox.location.pathname = '/lesson/fullscreen/v3/12345';

answerCode = -1;
const rejectedUnlock = unlock(111);
const rejected = await waitAI('111');
lessonSocket.receive(rejectedUnlock);
check('服务器拒绝时提示核对，不重复发送', () => {
  assert.match(rejected.submitStatus, /未获确认/);
  assert.strictEqual(calls.answers.length, 5);
});

controls.autoSubmit.checked = false;
controls.autoSubmit.listeners.change();
sandbox.location.pathname = '/lesson/fullscreen/v3/54321';
answerCode = 0;
unlock(114);
await waitAI('114');
check('换课后恢复默认勾选并提交新题', () => {
  assert.strictEqual(calls.answers.length, 6);
  assert.strictEqual(calls.answers[5].body.problemId, 114);
});

// 固定随机值, 检查单选选择与多选排除的是同一个位置。
sandbox.Math = Object.create(Math);
sandbox.Math.random = () => 0.6;
aiReply = '[] 诊断 Diagnosing';
unlock(105);
const randomSingle = await waitAI('105');
check('单选没有识别到选项时随机提交一项并显示结果', () => {
  assert.strictEqual(randomSingle.aiAnswer, aiReply);
  assert.deepStrictEqual(calls.answers[6].body.result, ['C']);
  assert.strictEqual(randomSingle.submitStatus, '未识别到答案，随机选择 C。答案已提交');
});

aiReply = '[]';
unlock(116);
const randomMulti = await waitAI('116');
check('多选没有识别到选项时随机排除一项并显示提交结果', () => {
  assert.deepStrictEqual(calls.answers[7].body.result, ['A', 'B', 'D']);
  assert.strictEqual(randomMulti.submitStatus, '未识别到答案，随机选择 A、B、D。答案已提交');
});

answerCode = -1;
aiReply = 'A 不正确，答案是 [B] 诊断 Diagnosing';
unlock(115);
const randomRejected = await waitAI('115');
check('随机提交未获确认时仍显示实际选择的选项', () => {
  assert.deepStrictEqual(calls.answers[8].body.result, ['C']);
  assert.match(randomRejected.submitStatus, /随机选择 C。提交未获确认/);
});

const refreshHint = '课程网页显示的结果可能没有更新，刷新页面即可看到成功提交';
check('自动提交成功时在提交状态下方显示刷新提示', () => {
  controls.back.listeners.click({ stopPropagation() {} });
  controls.questions.find(question => question.dataset.q === '116').listeners.click();
  assert.ok(controls.questionPanel.innerHTML.includes(`答案已提交</div><div class="muted">${refreshHint}</div>`));
});
check('自动提交未获确认时不显示刷新提示', () => {
  controls.back.listeners.click({ stopPropagation() {} });
  controls.questions.find(question => question.dataset.q === '115').listeners.click();
  assert.match(controls.questionPanel.innerHTML, /提交未获确认/);
  assert.ok(!controls.questionPanel.innerHTML.includes(refreshHint));
});

console.log('\n===== yuketang-answerking 核心逻辑测试结果 =====');
for (const r of results) console.log(r);
console.log(`共 ${results.length} 项，失败 ${results.filter(r => r.startsWith('❌')).length} 项`);
process.exit(process.exitCode || 0);
