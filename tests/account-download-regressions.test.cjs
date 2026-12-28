const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');

function source(file, platform = 'MP-WEIXIN') {
  let text = fs.readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.vue')) text = text.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
  const stack = [true];
  text = text.split(/\r?\n/).filter(line => {
    const condition = line.match(/^\s*\/\/ #(ifdef|ifndef) (.+)$/);
    if (condition) { stack.push(stack[stack.length - 1] && (condition[1] === 'ifdef' ? condition[2] === platform : condition[2] !== platform)); return false; }
    if (/^\s*\/\/ #endif/.test(line)) { stack.pop(); return false; }
    return stack[stack.length - 1];
  }).join('\n');
  return text.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];?/g, '');
}
function component(file, mocks, platform) {
  const context = { console, ...mocks };
  vm.runInNewContext(source(file, platform).replace('export default', 'component ='), context);
  const options = context.component;
  return { ...options.data(), ...options.methods, $store: { state: { token: 'test-session' } } };
}
function documentTools(uni) {
  const ctx = { uni };
  vm.runInNewContext(source('utils/document-file.js').replace(/export /g, ''), ctx);
  return ctx;
}
function storeFixture() {
  const storage = { token: 'old', phone: 'old-phone', auth_waiting: true, auth_success_1: true, brandConfig: {}, YHT_MINI_API_BASE: 'https://api.example/api' };
  let resolveInfo;
  const uni = { getStorageSync: key => storage[key], setStorageSync: (key, value) => { storage[key] = value; },
    getStorageInfoSync: () => ({ keys: Object.keys(storage) }), removeStorageSync: key => { delete storage[key]; } };
  const ctx = { uni, Vue: { use() {} }, Vuex: { Store: function(options) { return options; } },
    setting: { share: {} }, runtimeConfig: {}, info: () => new Promise(resolve => { resolveInfo = resolve; }) };
  vm.runInNewContext(source('store/index.js').replace('export default store;', 'result = store;'), ctx);
  const store = ctx.result;
  store.commit = (name, value) => store.mutations[name](store.state, value);
  return { store, storage, uni, resolveInfo: value => resolveInfo(value) };
}

test('account switch clears previous profile and account cache but keeps endpoint/brand', () => {
  const { store, storage } = storeFixture();
  store.state.userInfo = { id: 1 };
  store.commit('setToken', 'new');
  assert.equal(store.state.userInfo, '');
  assert.equal(storage.phone, undefined);
  assert.equal(storage.auth_success_1, undefined);
  assert.ok(storage.brandConfig);
  assert.equal(storage.YHT_MINI_API_BASE, 'https://api.example/api');
});
test('explicit logout clears token and personal info', () => {
  const { store, storage } = storeFixture();
  store.commit('clearSession');
  assert.equal(store.state.token, ''); assert.equal(storage.token, undefined);
});
test('late user info cannot overwrite newly logged-in account', async () => {
  const fixture = storeFixture(); const { store } = fixture;
  const result = store.actions.uinfo({ commit: store.commit, state: store.state });
  store.commit('setToken', 'new'); store.commit('setUserInfo', { id: 2 });
  fixture.resolveInfo({ id: 1 });
  assert.equal(await result, null); assert.equal(store.state.userInfo.id, 2);
});
function requestFixture() {
  const { store, uni } = storeFixture(); let pending;
  uni.request = options => { pending = options; };
  uni.showModal = () => {}; uni.showToast = () => {};
  const ctx = { store, uni, config: { getBaseUrl: () => 'https://api.example/api' } };
  vm.runInNewContext(source('utils/request.js').replace('export default request;', 'result = request;'), ctx);
  return { store, request: ctx.result, respond: data => pending.success({ data }) };
}
for (const code of [1000, 1010, 1051]) {
  test(`authentication error ${code} rejects rather than leaving buttons pending`, async () => {
    const { request, respond, store } = requestFixture();
    const result = request({ url: '/test' }); respond({ code, message: 'expired' });
    await assert.rejects(result, error => error.code === code);
    assert.equal(store.state.token, '');
  });
}
test('late authentication failure cannot clear new session', async () => {
  const { request, respond, store } = requestFixture();
  const result = request({ url: '/test' }); store.commit('setToken', 'new');
  respond({ code: 1010 });
  await assert.rejects(result, error => error.code === 'SESSION_CHANGED');
  assert.equal(store.state.token, 'new');
});
test('successful payload unwrapping remains compatible', async () => {
  const { request, respond } = requestFixture();
  const result = request({ url: '/test' }); respond({ code: 0, data: { id: 2 } });
  assert.equal((await result).id, 2);
});
test('failed remote logout still clears local session and relaunches login', async () => {
  const fixture = storeFixture(); let launched;
  const ctx = { console, logout: () => Promise.reject(new Error('offline')), uni: { reLaunch: options => { launched = options.url; } },
    mapState: () => ({}), setting: {}, mapGetters: () => ({}) };
  // Evaluate only the logout method; the rest of this page imports unrelated UI components.
  const method = source('pages/user/index.vue').match(/    logout\(\) \{([\s\S]*?)\n    \},\n    handleShare/)[1];
  vm.runInNewContext(`fn = function() {${method}}`, ctx);
  ctx.fn.call({ $store: fixture.store });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.store.state.token, ''); assert.equal(launched, '/pages/login/login?logout=1');
});
test('download rejects non-success HTTP bodies instead of sharing error pages', async () => {
  const tools = documentTools({ downloadFile: options => options.success({ statusCode: 403, tempFilePath: 'error-page' }) });
  await assert.rejects(tools.downloadDocumentFile('https://files.example/test.pdf'), /文件下载失败/);
});
test('document opens temporary file with explicit extension and menu', async () => {
  let opened;
  const tools = documentTools({ downloadFile: options => options.success({ statusCode: 200, tempFilePath: 'tmp-no-extension' }),
    openDocument: options => { opened = options; options.success(); } });
  const file = await tools.downloadDocumentFile('https://files.example/a.docx?signature=test');
  await tools.openDocumentFile(file, tools.documentFileType('https://files.example/a.docx?signature=test'));
  assert.equal(opened.fileType, 'docx'); assert.equal(opened.filePath, file); assert.equal(opened.showMenu, true);
});
test('native sharing uses wx API directly with a prepared PDF, not unavailable uni API', async () => {
  let shared;
  const page = component('pages/user/file/shareFile.vue', { wx: { shareFileMessage: options => { shared = options; options.complete(); } }, uni: {} });
  page.filePath = 'tmp.pdf'; page.contractData = { name: '已签合同.pdf' };
  await page.share();
  assert.equal(shared.filePath, 'tmp.pdf'); assert.equal(shared.fileName, '已签合同.pdf'); assert.equal(page.sharing, false);
});
test('older WeChat can open PDF when file sharing API is absent', async () => {
  let opened;
  const page = component('pages/user/file/shareFile.vue', { wx: {}, uni: {}, openDocumentFile: async (file, type) => { opened = [file, type]; } });
  page.filePath = 'tmp.pdf'; await page.share();
  assert.deepEqual(opened, ['tmp.pdf', 'pdf']); assert.equal(page.sharing, false);
});
test('native share failure produces visible feedback and allows retry', async () => {
  let message;
  const page = component('pages/user/file/shareFile.vue', {
    wx: { shareFileMessage: options => { options.fail({ errMsg: 'file not found' }); options.complete(); } },
    uni: { showToast: options => { message = options.title; } }
  });
  page.filePath = 'stale.pdf'; page.contractData = { name: '合同' };
  await page.share();
  assert.equal(page.sharing, false); assert.equal(page.filePath, ''); assert.match(message, /分享失败/);
});
test('private contract download retries only through existing PDF proxy', async () => {
  const urls = [];
  const page = component('pages/user/file/shareFile.vue', { uni: {}, config: { getBaseUrl: () => 'https://api.example/api' },
    downloadDocumentFile: async url => { urls.push(url); if (urls.length === 1) throw new Error('403'); return 'tmp.pdf'; } });
  page.contractData = { url: 'https://files.example/a.pdf' };
  assert.equal(await page.prepareFile(), true);
  assert.equal(urls[1], 'https://api.example/api/upload/v1/pdf?url=https%3A%2F%2Ffiles.example%2Fa.pdf');
});
test('H5 document reserves window synchronously before requesting signed URL', async () => {
  const events = [];
  const popup = { location: { replace: url => events.push(url) }, close() {} };
  const page = component('pages/user/template/document-detail.vue', {
    uni: { showLoading() {}, hideLoading() {} }, window: { open: () => { events.push('window'); return popup; } },
    getDocumentDownloadUrl: async () => { events.push('authorization'); return 'https://files.example/a.pdf'; }
  }, 'H5');
  await page.downloadDocument();
  assert.deepEqual(events, ['window', 'authorization', 'https://files.example/a.pdf']);
  assert.equal(popup.opener, null); assert.equal(page.downloading, false);
});
test('H5 authorization failure closes reserved window and shows error after loading ends', async () => {
  const events = [];
  const page = component('pages/user/template/document-detail.vue', {
    uni: { showLoading() {}, hideLoading: () => events.push('hide'), showToast: () => events.push('toast') },
    window: { open: () => ({ close: () => events.push('close') }) },
    getDocumentDownloadUrl: async () => { throw new Error('下载授权失败'); }
  }, 'H5');
  await page.downloadDocument(); assert.deepEqual(events, ['close', 'hide', 'toast']);
});
test('service submit prevents double click and reports only persisted success', async () => {
  let resolve; let calls = 0; let closed = 0; const events = [];
  const page = component('pages/content/service-detail.vue', { mapState: () => ({}), customNav: {},
    uni: { showLoading() {}, hideLoading: () => events.push('hide'), showToast: options => events.push(options.title) },
    applyService: () => { calls++; return new Promise(done => { resolve = done; }); } });
  page.formData = { name: '测试', mobile: '13800000000' }; page.serviceDetail.id = 20;
  page.$refs = { servicePopup: { close: () => { closed++; } } };
  const first = page.handleSubmitForm(); await page.handleSubmitForm();
  resolve('123456'); await first;
  assert.equal(calls, 1); assert.equal(closed, 1);
  assert.deepEqual(events, ['hide', '服务申请已提交']);
});
test('service submit empty response is failure, not success or a null dereference', async () => {
  let message;
  const page = component('pages/content/service-detail.vue', { mapState: () => ({}), customNav: {},
    uni: { showLoading() {}, hideLoading() {}, showToast: options => { message = options.title; } }, applyService: async () => null });
  page.formData = { name: '测试', mobile: '13800000000' }; page.serviceDetail.id = 20;
  await page.handleSubmitForm(); assert.equal(message, '提交失败，请重试'); assert.equal(page.submitting, false);
});
test('phone authorization code is passed separately from WeChat login code', () => {
  const text = source('pages/login/login.vue');
  assert.match(text, /appletsLogin\(\{\s*code: loginRes.code,\s*phoneCode: phoneAuth.code,/);
});

const externalContractInfoPath = path.join(root, '../esign-manage-admin/src/views/external/contractInfo/index.vue');
const externalSkipReason = fs.existsSync(externalContractInfoPath)
  ? false
  : 'requires sibling esign-manage-admin repository (closed-source, not included in public repo)';

function externalDownload(mini, url) {
  const text = fs.readFileSync(externalContractInfoPath, 'utf8');
  const method = text.match(/  const share = \(\) => \{([\s\S]*?)^  \};/m)[1];
  const events = [];
  const context = {
    shareInMiniProgram: { value: mini }, contractId: { value: '123' }, detailUrl: { value: url },
    getPdfUrl: value => value ? '/api/upload/v1/pdf?url=encoded' : '',
    wx: { miniProgram: { redirectTo: value => events.push(value.url) } },
    window: { open: value => { events.push(value); return {}; } },
    Message: { error: value => events.push(value), warning: value => events.push(value) }
  };
  vm.runInNewContext(`share = () => {${method}}`, context);
  context.share(); return events;
}
test('embedded mini contract detail routes to native file sharing', { skip: externalSkipReason }, () => {
  assert.deepEqual(externalDownload(true, 'https://files.example/a.pdf'), ['/pages/user/file/shareFile?contractId=123']);
});
test('browser contract detail downloads even though wx SDK exists', { skip: externalSkipReason }, () => {
  assert.deepEqual(externalDownload(false, 'https://files.example/a.pdf'), ['/api/upload/v1/pdf?url=encoded']);
});
test('contract detail without a file shows feedback instead of opening empty window', { skip: externalSkipReason }, () => {
  assert.deepEqual(externalDownload(false, ''), ['合同暂未生成可下载文件']);
});
