const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

test('loaded brand logo replaces the text fallback instead of covering it', () => {
  const page = fs.readFileSync(path.join(root, 'pages/login/login.vue'), 'utf8');
  const block = page.match(/<view class="brand-logo">([\s\S]*?)<\/view>/);

  assert.ok(block, 'login brand logo block must exist');
  assert.match(block[1], /<text v-if="loginLogoVisibility\.showFallback" class="brand-logo-fallback">签<\/text>/);
  assert.match(block[1], /<image[\s\S]*v-if="loginLogoVisibility\.showImage"/);
  assert.match(block[1], /@load="handleLoginLogoLoad"/);
  assert.match(block[1], /@error="handleLoginLogoError"/);
});

function logoStateTools() {
  const context = {};
  const source = fs
    .readFileSync(path.join(root, 'utils/brand-logo-state.js'), 'utf8')
    .replace(/export /g, '');
  vm.runInNewContext(source, context);
  return context;
}

function logoEvent(source) {
  return { currentTarget: { dataset: { logoSource: source } } };
}

test('missing or failed logo shows only the fallback', () => {
  const tools = logoStateTools();
  const state = tools.createBrandLogoState();

  assert.deepEqual(
    { ...tools.getBrandLogoVisibility(state) },
    { showFallback: true, showImage: false, imageReady: false }
  );

  tools.syncBrandLogoSource(state, 'https://assets.example/missing.png');
  assert.equal(tools.markBrandLogoFailed(state, logoEvent(state.source)), true);
  assert.deepEqual(
    { ...tools.getBrandLogoVisibility(state) },
    { showFallback: true, showImage: false, imageReady: false }
  );
});

test('loaded transparent logo removes the fallback text', () => {
  const tools = logoStateTools();
  const state = tools.createBrandLogoState('https://assets.example/transparent.png');

  assert.deepEqual(
    { ...tools.getBrandLogoVisibility(state) },
    { showFallback: true, showImage: true, imageReady: false }
  );
  assert.equal(tools.markBrandLogoLoaded(state, logoEvent(state.source)), true);
  assert.deepEqual(
    { ...tools.getBrandLogoVisibility(state) },
    { showFallback: false, showImage: true, imageReady: true }
  );
});

test('brand source change resets state and ignores stale image events', () => {
  const tools = logoStateTools();
  const first = 'https://assets.example/first.png';
  const second = 'https://assets.example/second.png';
  const state = tools.createBrandLogoState(first);

  tools.markBrandLogoLoaded(state, logoEvent(first));
  tools.syncBrandLogoSource(state, second);
  assert.equal(tools.markBrandLogoFailed(state, logoEvent(first)), false);
  assert.equal(tools.markBrandLogoLoaded(state, logoEvent(first)), false);
  assert.deepEqual(
    { ...tools.getBrandLogoVisibility(state) },
    { showFallback: true, showImage: true, imageReady: false }
  );

  assert.equal(tools.markBrandLogoLoaded(state, logoEvent(second)), true);
  assert.deepEqual(
    { ...tools.getBrandLogoVisibility(state) },
    { showFallback: false, showImage: true, imageReady: true }
  );
});
