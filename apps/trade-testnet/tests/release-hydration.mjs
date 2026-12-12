// Run against a production preview with BASE and an optional CHROMIUM_PATH.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const base = process.env.BASE || 'http://127.0.0.1:3190';
const routes = ['/activity', '/portfolio', '/', '/market/pudge-xudt', '/launch'];
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
const errors = [];

try {
  for (let round = 0; round < 6; round++) {
    for (const route of routes) {
      const context = await browser.newContext({colorScheme: 'light', locale: 'zh-CN', timezoneId: 'Asia/Shanghai'});
      try {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        page.on('pageerror', error => errors.push({round, route, message: error.message}));
        page.on('console', message => {
          if (message.type() === 'error' && /hydration|Minified React error #418/i.test(message.text())) {
            errors.push({round, route, message: message.text()});
          }
        });
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', {
          offline: false, latency: 120, downloadThroughput: 500 * 1024, uploadThroughput: 500 * 1024,
        });
        await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
        await page.addInitScript(() => {
          localStorage.setItem('roveko-locale', 'zh-CN');
          localStorage.setItem('brant-theme', 'light');
        });
        const response = await page.goto(new URL(route, base).href, {waitUntil: 'domcontentloaded', timeout: 20_000});
        assert.equal(response.status(), 200, route);
        await page.waitForFunction(() => document.documentElement.lang === 'zh-CN', null, {timeout: 20_000});
        const theme = await page.locator('html').getAttribute('data-theme');
        if (theme !== 'light') errors.push({round, route, message: `Saved light theme became ${theme}`});
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}

assert.deepEqual(errors, [], 'Unexpected errors hydrating the production shell');
console.log('Production hydration passed on all 30 throttled first loads.');
