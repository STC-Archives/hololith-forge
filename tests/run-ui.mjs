import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-ui',
  server: { host: '127.0.0.1', port: 0, open: false, watch: null },
  logLevel: 'error',
});
let browser;
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' || /GPUValidationError|invalid (shader|bind group)|Error while parsing WGSL/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  for (const test of ['gpu', 'demo-ui', 'collision']) {
    await page.goto(url + 'tests/' + test + '.html');
    await page.waitForFunction(() => /^(PASS|FAIL)/.test(document.querySelector('#result')?.textContent), null, { timeout: 150000 });
    const report = await page.locator('#result').innerText();
    console.log(report);
    if (errors.length || !report.startsWith('PASS')) throw new Error([report, ...errors.slice(0, 5)].join('\n'));
  }
  // Verify the meter uses a live render loop, survives a reload and
  // stays independent of text entry and scene playback.
  await page.goto(url);
  const fps = page.locator('[data-action="fps"]');
  const meter = page.locator('#frame-rate');
  await fps.click();
  await page.locator('#home-search-input').press('p');
  if (!await meter.isVisible()) throw new Error('搜索框输入触发了 FPS 快捷键');
  await page.reload();
  await page.waitForFunction(() => /[1-9]\d* FPS · [\d.]+ ms/.test(document.querySelector('#frame-rate')?.textContent));
  if (!await meter.isVisible()) throw new Error('刷新后丢失 FPS 偏好');
  await fps.click();
  console.log('PASS · FPS 数值、键盘焦点和偏好记忆');

  // Exercise a real pen contact, including pointer capture and GPU readback.
  await page.goto(url + 'voxel-sculpt');
  await page.locator('[data-choice="rabbit"]').click();
  await page.waitForFunction(() => document.querySelector('.lab-metric strong')?.textContent.endsWith('面')
    && document.querySelector('[data-choice="rabbit"]')?.ariaPressed==='true');
  const metric = page.locator('.lab-metric strong');
  const undo = page.getByRole('button', { name: '撤销' });
  const original = await metric.innerText();
  await page.mouse.click(700, 495);
  await page.waitForFunction(before => document.querySelector('.lab-metric strong').textContent !== before, original);
  await undo.click();
  await page.waitForFunction(before => document.querySelector('.lab-metric strong').textContent === before, original);
  if (errors.length || !await undo.isDisabled()) throw new Error('雕刻撤销失败 ' + errors[0]);
  console.log('PASS · 体素笔刷与整笔撤销，恢复到 ' + original);

  // The brush stops auto-rotation. A ticking browser animation loop alone
  // must not be counted as frames. Resume from the same pose and preference.
  await fps.click();
  await page.waitForFunction(() => document.querySelector('#frame-rate').textContent==='按需渲染');
  await page.locator('[data-param="autoRotate"]').evaluate(input=>input.click());
  await page.waitForFunction(() => /[1-9]\d* FPS · [\d.]+ ms/.test(document.querySelector('#frame-rate').textContent));
  if (errors.length) throw new Error(errors[0]);
  console.log('PASS · 停止重绘后显示按需渲染，恢复动画后重新计数');
} finally {
  await browser?.close();
  await server.close();
}
