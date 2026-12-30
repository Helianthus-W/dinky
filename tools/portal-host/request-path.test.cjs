const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const ts = require(path.join(root, 'dinky-web/node_modules/typescript'));
const axios = require(path.join(root, 'dinky-web/node_modules/.pnpm/axios@0.27.2/node_modules/axios'));
const location = { origin: 'https://portal.test', pathname: '/realtime/datastudio' };
let embedded = true;
const controller = new AbortController();
const micro = { microHost: () => embedded ? { apiBase: '/dinky-api' } : undefined, isMicroApp: () => embedded, mountSignal: () => controller.signal };

function compile(file, dependencies = {}, extras = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  vm.runInNewContext(code, {
    exports, window: { location }, sessionStorage: { getItem: () => '1' },
    require: (id) => dependencies[id] || (['./microApp', '@/utils/microApp'].includes(id) ? micro : {}), ...extras
  }, { filename: file });
  return exports;
}

(async () => {
  const portal = compile('dinky-web/src/utils/portal.ts');
  let enabled = true;
  const config = compile('dinky-web/src/requestErrorConfig.ts', {
    '@/utils/portal': { ...portal, isPortalMode: () => enabled, portalCsrf: () => 'fixture-csrf' }
  });
  const intercept = config.errorConfig.requestInterceptors[0];
  for (const url of ['/api/task/getUserTask', 'api/task/getUserTask', './api/task/getUserTask']) {
    const request = intercept({ baseURL: '.', url, headers: { Accept: 'application/json' } });
    assert.equal(axios.getUri(request), location.origin + '/dinky-api/api/task/getUserTask');
    assert.equal(request.headers['X-Dinky-Tenant-Id'], '1');
    assert.equal(request.headers['X-Dinky-CSRF'], 'fixture-csrf');
    assert.equal(request.headers.Accept, 'application/json');
  }
  // Exercise an actual Axios request adapter after interceptor processing.
  const client = axios.create({ baseURL: '.' });
  client.interceptors.request.use(intercept);
  await client.get('/api/task/getUserTask', {
    adapter: async (request) => {
      assert.equal(axios.getUri(request), location.origin + '/dinky-api/api/task/getUserTask');
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config: request };
    }
  });
  location.pathname = '/';
  embedded = false;
  assert.equal(axios.getUri(intercept({ baseURL: '.', url: '/api/current' })), location.origin + '/api/current');
  enabled = false;
  const local = intercept({ baseURL: '.', url: '/api/current' });
  assert.equal(local.baseURL, '.');
  assert.equal(local.url, '/api/current');
  console.log('PASS: PORTAL Axios origin/path, request headers, actual adapter, root deployment and LOCAL compatibility');
})().catch((error) => { console.error(error); process.exitCode = 1; });
