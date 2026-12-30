const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const ts = require(path.join(root, 'dinky-web/node_modules/typescript'));
const React = require(path.join(root, 'dinky-web/node_modules/react'));
const server = require(path.join(root, 'dinky-web/node_modules/react-dom/server'));
const rendered = [];

function compile(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: (id) => {
      if (id === 'react/jsx-runtime') return require(path.join(root, 'dinky-web/node_modules/react/jsx-runtime'));
      if (!(id in dependencies)) throw new Error('Unexpected dependency: ' + id);
      return dependencies[id];
    }
  }, { filename: file });
  return exports;
}

const text = compile('dinky-web/src/utils/errorMessage.ts');
const messages = compile('dinky-web/src/utils/messages.tsx', {
  '@/utils/errorMessage': text,
  '@/utils/intl': { l: (id) => id },
  '@/utils/modals': { ErrorModelWithCode() {} },
  '@ant-design/icons': { InfoCircleOutlined: () => null },
  antd: {
    Button: ({ children }) => React.createElement('button', null, children),
    Typography: { Paragraph: ({ children }) => React.createElement('p', null, children) },
    message: { error: (content) => { rendered.push(content); } },
    notification: { open: (config) => { rendered.push(config.description); } }
  }
});

(async () => {
  const failure = new Error('fixture original failure');
  failure.config = { password: 'MUST_NOT_RENDER' };
  messages.ErrorMessage(failure);
  await messages.ErrorMessageAsync(failure);
  messages.ErrorNotification(failure);
  messages.ErrorMessage({ config: { password: 'MUST_NOT_RENDER' } });
  const output = rendered.map((content) => server.renderToStaticMarkup(React.createElement('div', null, content))).join('');
  assert.ok(output.includes('fixture original failure'));
  assert.ok(output.includes('app.request.failed'));
  assert.ok(!output.includes('MUST_NOT_RENDER'));
  assert.equal(text.errorMessageText(null, 'fallback'), 'fallback');
  assert.equal(text.errorMessageText({ message: 'plain object failure' }, 'fallback'), 'plain object failure');
  console.log('PASS: original Error messages render in React, async/notification paths, fallback, no request object serialization');
})().catch((error) => { console.error(error); process.exitCode = 1; });
