const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function readSource(file, platform = 'MP-WEIXIN') {
  let text = fs.readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.vue')) {
    text = text.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
  }
  const stack = [true];
  text = text
    .split(/\r?\n/)
    .filter((line) => {
      const condition = line.match(/^\s*\/\/ #(ifdef|ifndef) (.+)$/);
      if (condition) {
        stack.push(
          stack[stack.length - 1] &&
            (condition[1] === 'ifdef' ? condition[2] === platform : condition[2] !== platform)
        );
        return false;
      }
      if (/^\s*\/\/ #endif/.test(line)) {
        stack.pop();
        return false;
      }
      return stack[stack.length - 1];
    })
    .join('\n');
  return text.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];?/g, '');
}

function loadEsmModule(file) {
  const ctx = {};
  vm.runInNewContext(readSource(file).replace(/export /g, ''), ctx);
  return ctx;
}

const {
  isServerPersonalAuthVerified,
  hasValidAuthLaunchUrl,
} = loadEsmModule('utils/personal-auth-state.js');
const { parseUploadResponse } = loadEsmModule('utils/upload-response.js');

function loadComponent(file, mocks = {}, platform = 'MP-WEIXIN') {
  const context = {
    console,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    mapState: () => ({}),
    mapActions: () => ({}),
    isServerPersonalAuthVerified,
    hasValidAuthLaunchUrl,
    ...mocks,
  };
  vm.runInNewContext(readSource(file, platform).replace('export default', 'component ='), context);
  const options = context.component;
  const instance = {
    ...options.data(),
    ...options.methods,
  };
  if (typeof options.onLoad === 'function') {
    instance.onLoad = options.onLoad;
  }
  if (typeof options.onUnload === 'function') {
    instance.onUnload = options.onUnload;
  }
  return instance;
}

function loadUploadFn(uni, platform = 'MP-WEIXIN') {
  const context = {
    console,
    Error,
    uni,
    config: { getBaseUrl: () => 'https://api.example.com/api' },
    store: { state: { token: 'test-token' } },
    parseUploadResponse,
  };
  const code = readSource('api/upload.js', platform).replace(/export\s+function\s+upload/, 'function upload');
  vm.runInNewContext(`${code}\nresult = upload;`, context);
  return context.result;
}

test('isServerPersonalAuthVerified requires both server localAuthState=3 and authenticated userInfo', () => {
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3, globalAuthState: 2 }, { authentication: true }),
    true
  );
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3 }, { authentication: true }),
    true
  );
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3, globalAuthState: '2' }, { authentication: 1 }),
    true
  );
  // Pending or unauthenticated local state must never be treated as verified
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 2, globalAuthState: 2 }, { authentication: true }),
    false
  );
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 1, globalAuthState: 2 }, { authentication: true }),
    false
  );
  // Non-eSignBao synchronous 2-factor channels may report globalAuthState=1 after local auth succeeds;
  // signing still validates global signing channel state via contract/detail/index.vue checkGlobalAuthState.
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3, globalAuthState: 1 }, { authentication: true }),
    true
  );
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3, globalAuthState: 3 }, { authentication: true }),
    true
  );
  // Missing/false userInfo or failed authState fetch must block
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3, globalAuthState: 2 }, { authentication: false }),
    false
  );
  assert.equal(
    isServerPersonalAuthVerified({ localAuthState: 3, globalAuthState: 2 }, null),
    false
  );
  assert.equal(isServerPersonalAuthVerified(null, { authentication: true }), false);
  assert.equal(
    isServerPersonalAuthVerified(
      { __loadFailed: true, localAuthState: 3, globalAuthState: 2 },
      { authentication: true }
    ),
    false
  );
});

test('hasValidAuthLaunchUrl accepts only real http(s) URLs', () => {
  assert.equal(hasValidAuthLaunchUrl('https://rzw5111833684.h5.esign.cn/auth/index?flowId=123'), true);
  assert.equal(hasValidAuthLaunchUrl('  http://127.0.0.1:8080/auth?id=1  '), true);
  for (const invalid of ['', '   ', null, undefined, 'null', 'undefined', {}, 123, '/relative', 'javascript:alert(1)', 'https://']) {
    assert.equal(hasValidAuthLaunchUrl(invalid), false, `expected invalid launch url: ${String(invalid)}`);
  }
});

test('parseUploadResponse safely handles valid JSON, HTTP 413/502/504 HTML, malformed JSON, and business errors', () => {
  const okStr = parseUploadResponse({
    statusCode: 200,
    data: JSON.stringify({ code: 0, flag: true, data: 'https://assets.example.com/a.png' }),
  });
  assert.equal(okStr.ok, true);
  assert.equal(okStr.data, 'https://assets.example.com/a.png');

  const okObj = parseUploadResponse({
    statusCode: 200,
    data: { code: 0, data: { url: 'https://assets.example.com/b.png' } },
  });
  assert.equal(okObj.ok, true);
  assert.deepEqual(okObj.data, { url: 'https://assets.example.com/b.png' });

  const err413 = parseUploadResponse({
    statusCode: 413,
    data: '<html><head><title>413 Request Entity Too Large</title></head></html>',
  });
  assert.equal(err413.ok, false);
  assert.equal(err413.statusCode, 413);
  assert.match(err413.message, /过大/);

  const err502 = parseUploadResponse({
    statusCode: 502,
    data: '<html><body>502 Bad Gateway</body></html>',
  });
  assert.equal(err502.ok, false);
  assert.equal(err502.statusCode, 502);
  assert.match(err502.message, /暂不可用/);

  const err504 = parseUploadResponse({
    statusCode: 504,
    data: '<html><body>504 Gateway Time-out</body></html>',
  });
  assert.equal(err504.ok, false);
  assert.equal(err504.statusCode, 504);
  assert.match(err504.message, /超时/);

  const err500Json = parseUploadResponse({
    statusCode: 500,
    data: JSON.stringify({ code: 500, message: 'OSS 写入失败' }),
  });
  assert.equal(err500Json.ok, false);
  assert.equal(err500Json.message, 'OSS 写入失败');

  const malformed200 = parseUploadResponse({
    statusCode: 200,
    data: '<html>not json</html>',
  });
  assert.equal(malformed200.ok, false);
  assert.match(malformed200.message, /响应异常/);

  const bizError = parseUploadResponse({
    statusCode: 200,
    data: JSON.stringify({ code: 500, flag: false, message: '文件格式不支持', data: 'debug' }),
  });
  assert.equal(bizError.ok, false);
  assert.equal(bizError.message, '文件格式不支持');

  const emptyData = parseUploadResponse({
    statusCode: 200,
    data: JSON.stringify({ code: 0, data: null, message: '' }),
  });
  assert.equal(emptyData.ok, false);
  assert.equal(emptyData.message, '上传失败！');

  assert.equal(parseUploadResponse(null).ok, false);
  assert.equal(parseUploadResponse(undefined).ok, false);
});

for (const scenario of [
  { name: 'H5 uploadFile', platform: 'H5', compressFail: false },
  { name: 'MP-WEIXIN compress success uploadFile', platform: 'MP-WEIXIN', compressFail: false },
  { name: 'MP-WEIXIN compress fallback uploadFile', platform: 'MP-WEIXIN', compressFail: true },
]) {
  test(`${scenario.name} rejects cleanly with Error and toast on HTTP 413 HTML instead of hanging`, async () => {
    const toasts = [];
    const uni = {
      getSystemInfoSync: () => ({ platform: 'ios' }),
      showToast: (opts) => toasts.push(opts.title),
      compressImage: (opts) => {
        if (scenario.compressFail) {
          opts.fail({ errMsg: 'compress failed' });
        } else {
          opts.success({ tempFilePath: '/tmp/compressed.jpg' });
        }
      },
      uploadFile: (opts) => {
        opts.success({
          statusCode: 413,
          data: '<html><title>413 Request Entity Too Large</title></html>',
        });
      },
    };
    const upload = loadUploadFn(uni, scenario.platform);
    await assert.rejects(upload({ path: '/tmp/origin.jpg', size: 1024 }), (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /过大/);
      return true;
    });
    assert.equal(toasts.length, 1);
    assert.match(toasts[0], /过大/);
  });

  test(`${scenario.name} resolves payload.data on valid JSON`, async () => {
    const uni = {
      getSystemInfoSync: () => ({ platform: 'ios' }),
      showToast: () => {},
      compressImage: (opts) => {
        if (scenario.compressFail) {
          opts.fail({ errMsg: 'compress failed' });
        } else {
          opts.success({ tempFilePath: '/tmp/compressed.jpg' });
        }
      },
      uploadFile: (opts) => {
        opts.success({
          statusCode: 200,
          data: JSON.stringify({ code: 0, flag: true, data: 'https://assets.example.com/ok.png' }),
        });
      },
    };
    const upload = loadUploadFn(uni, scenario.platform);
    const result = await upload({ path: '/tmp/origin.jpg', size: 1024 });
    assert.equal(result, 'https://assets.example.com/ok.png');
  });
}

test('Certification onLoad(type=2) does not enter success without server verification', async () => {
  const storageWrites = [];
  let recordFetched = false;
  const page = loadComponent('pages/user/personal/Certification.vue', {
    reg: { idCard: /.+/ },
    userInfoApi: {
      getAuthState: async () => ({ localAuthState: 1, globalAuthState: 1 }),
    },
    auth: async () => '',
    authUserRecord: async () => {
      recordFetched = true;
      return null;
    },
    uni: {
      getStorageSync: () => '13800000000',
      setStorageSync: (k, v) => storageWrites.push([k, v]),
      showToast: () => {},
    },
  });
  page.userInfo = { phone: '13800000000', nickname: '测试', authentication: false };
  page.uinfo = async () => ({ phone: '13800000000', nickname: '测试', authentication: false });
  page.onLoad({ type: '2', originType: 'sign', id: '99' });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(page.type, 1);
  assert.equal(recordFetched, true);
  assert.equal(storageWrites.length, 0);
});

test('Certification getCode() with empty auth() response checks server and shows toast when unverified', async () => {
  const toasts = [];
  const storageWrites = [];
  const page = loadComponent('pages/user/personal/Certification.vue', {
    reg: { idCard: /^\d{18}$/ },
    userInfoApi: {
      getAuthState: async () => ({ localAuthState: 2, globalAuthState: 3 }),
    },
    auth: async () => '',
    authUserRecord: async () => null,
    uni: {
      getStorageSync: () => '13800000000',
      setStorageSync: (k, v) => storageWrites.push([k, v]),
      showToast: (opts) => toasts.push(opts.title),
    },
  });
  page.userInfo = { phone: '13800000000', nickname: '测试', authentication: false };
  page.uinfo = async () => ({ phone: '13800000000', nickname: '测试', authentication: false });
  page.common = { showToast: (msg) => toasts.push(msg) };
  page.onLoad({ originType: 'sign', id: '101' });
  page.form.nickname = '张三';
  page.form.idNumber = '110101199001011234';
  page.form.phone = '13800000000';

  await page.getCode();
  assert.equal(page.type, 1);
  assert.equal(page.disabled, false);
  assert.equal(storageWrites.length, 0);
  assert.equal(toasts[0], '未获取到有效实名链接或认证仍在处理中，请稍后刷新状态');
});

test('Certification getCode() accepts synchronous non-eSignBao auth when localAuthState=3 and globalAuthState=1', async () => {
  const toasts = [];
  const storageWrites = [];
  const page = loadComponent('pages/user/personal/Certification.vue', {
    reg: { idCard: /^\d{18}$/ },
    userInfoApi: {
      getAuthState: async () => ({ localAuthState: 3, globalAuthState: 1 }),
    },
    auth: async () => '',
    authUserRecord: async () => null,
    setInterval: () => 1,
    clearInterval: () => {},
    uni: {
      getStorageSync: () => '13800000000',
      setStorageSync: (k, v) => storageWrites.push([k, v]),
      showToast: (opts) => toasts.push(opts.title),
    },
  });
  page.userInfo = { phone: '13800000000', nickname: '测试', authentication: false };
  page.uinfo = async () => ({ phone: '13800000000', nickname: '测试', authentication: true });
  page.common = { showToast: (msg) => toasts.push(msg) };
  page.onLoad({ originType: 'sign', id: '102' });
  page.form.nickname = '张三';
  page.form.idNumber = '110101199001011234';
  page.form.phone = '13800000000';

  await page.getCode();
  assert.equal(page.type, 2);
  assert.equal(page.disabled, false);
  assert.equal(storageWrites.length, 0);
  assert.equal(toasts.length, 0);
});

test('authWaiting checkStatus requires syncAuthState localAuthState=3 and never writes auth_success_*', async () => {
  const storageWrites = [];
  let stateResponse = { localAuthState: 2, globalAuthState: 2 };
  let userResponse = { authentication: true };
  const timers = [];
  const page = loadComponent('pages/user/personal/authWaiting.vue', {
    userInfoApi: {
      getAuthState: async () => stateResponse,
    },
    uni: {
      setStorageSync: (k, v) => storageWrites.push([k, v]),
      removeStorageSync: () => {},
      reLaunch: () => {},
    },
    setTimeout: (fn) => {
      timers.push(fn);
      return 1;
    },
  });
  page.contractId = '88';
  page.originType = 'sign';
  page.userInfo = userResponse;
  page.uinfo = async () => {
    page.userInfo = userResponse;
    return userResponse;
  };

  // localAuthState=2 must remain waiting even if userInfo.authentication is true
  await page.checkStatus();
  assert.equal(page.authState, 1);
  assert.equal(storageWrites.length, 0);

  // localAuthState=3 + globalAuthState=2 + userInfo.authentication=true transitions to success without writing auth_success_*
  stateResponse = { localAuthState: 3, globalAuthState: 2 };
  await page.checkStatus();
  assert.equal(page.authState, 2);
  assert.equal(storageWrites.length, 0);
  assert.equal(timers.length, 1);
});

test('contract detail toSign ignores legacy auth_success_* storage and relies on refreshed server state', async () => {
  const modals = [];
  const navigations = [];
  const storage = { auth_success_555: true };
  const page = loadComponent('pages/contract/detail/index.vue', {
    userInfoApi: {
      getAuthState: async () => ({ localAuthState: 1, globalAuthState: 1 }),
    },
    getCompanyState: async () => ({}),
    signerInfo: {},
    videoApi: {},
    config: { manageAdminUrl: 'https://admin.example.com/' },
    setting: { share: {} },
    uni: {
      getStorageSync: (k) => storage[k],
      setStorageSync: (k, v) => {
        storage[k] = v;
      },
      showModal: (opts) => modals.push(opts.content),
      showToast: () => {},
      navigateTo: (opts) => navigations.push(opts.url),
    },
  });
  page.contractId = '555';
  page.userInfo = { phone: '13800000000', authentication: false };
  page.mySignInfo = { signUrl: 'https://sign.example.com/flow/1' };
  page.signersList = [{ phone: '13800000000', signType: 1 }];
  page.uinfo = async () => page.userInfo;
  page.getCompanyList = () => {};
  page.checkVideoBeforeSign = (cb) => cb();

  page.toSign();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(navigations.length, 0);
  assert.equal(modals.length, 1);
  assert.match(modals[0], /个人认证/);
});

test('source regressions: optimistic auth_success_* cache removed while store cleanup compatibility remains', () => {
  const cert = fs.readFileSync(path.join(root, 'pages/user/personal/Certification.vue'), 'utf8');
  const certThree = fs.readFileSync(path.join(root, 'pages/user/personal/CertificationThree.vue'), 'utf8');
  const waiting = fs.readFileSync(path.join(root, 'pages/user/personal/authWaiting.vue'), 'utf8');
  const detail = fs.readFileSync(path.join(root, 'pages/contract/detail/index.vue'), 'utf8');
  const storeSrc = fs.readFileSync(path.join(root, 'store/index.js'), 'utf8');
  const uploadSrc = fs.readFileSync(path.join(root, 'api/upload.js'), 'utf8');
  const personalAuthStateSrc = fs.readFileSync(path.join(root, 'utils/personal-auth-state.js'), 'utf8');
  const uploadResponseSrc = fs.readFileSync(path.join(root, 'utils/upload-response.js'), 'utf8');

  assert.doesNotMatch(cert, /setStorageSync\([^)]*auth_success_|getStorageSync\([^)]*auth_success_/);
  assert.doesNotMatch(certThree, /setStorageSync\([^)]*auth_success_|getStorageSync\([^)]*auth_success_/);
  assert.doesNotMatch(waiting, /setStorageSync\([^)]*auth_success_|getStorageSync\([^)]*auth_success_/);
  assert.doesNotMatch(detail, /setStorageSync\([^)]*auth_success_|getStorageSync\([^)]*auth_success_/);
  assert.doesNotMatch(detail, /\|\|\s*authSuccess/);
  assert.match(storeSrc, /auth_success_/);
  assert.match(uploadSrc, /parseUploadResponse/);
  assert.doesNotMatch(uploadSrc, /JSON\.parse\(/);
  assert.equal((uploadSrc.match(/handleUploadSuccess\(/g) || []).length, 4); // 1 definition + 3 uni.uploadFile callbacks

  // Pure ESM utility exports matching utils/brand-logo-state.js and utils/document-file.js
  assert.match(personalAuthStateSrc, /export function isServerPersonalAuthVerified\b/);
  assert.match(personalAuthStateSrc, /export function hasValidAuthLaunchUrl\b/);
  assert.doesNotMatch(personalAuthStateSrc, /\bmodule\.exports\b/);
  assert.match(uploadResponseSrc, /export function parseUploadResponse\b/);
  assert.doesNotMatch(uploadResponseSrc, /\bmodule\.exports\b/);
});
