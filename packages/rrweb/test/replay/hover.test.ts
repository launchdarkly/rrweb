import * as fs from 'fs';
import * as path from 'path';
import { vi } from 'vitest';
import { launchPuppeteer, waitForRAF } from '../utils';
import { toMatchImageSnapshot } from 'jest-image-snapshot';
import type * as puppeteer from 'puppeteer';
import events from '../events/hover';

interface ISuite {
  code: string;
  styles: string;
  browser: puppeteer.Browser;
  page: puppeteer.Page;
}

expect.extend({ toMatchImageSnapshot });

describe('replayer', function () {
  vi.setConfig({ testTimeout: 20_000, hookTimeout: 30_000 });

  let code: ISuite['code'];
  let styles: ISuite['styles'];
  let browser: ISuite['browser'];
  let page: ISuite['page'];

  beforeAll(async () => {
    browser = await launchPuppeteer();

    const bundlePath = path.resolve(__dirname, '../../dist/rrweb.umd.cjs');
    const stylePath = path.resolve(
      __dirname,
      '../../src/replay/styles/style.css',
    );
    code = fs.readFileSync(bundlePath, 'utf8');
    styles = fs.readFileSync(stylePath, 'utf8');
  });

  beforeEach(async () => {
    page = await browser.newPage();
    await page.goto('about:blank');
    await page.addStyleTag({
      content: styles,
    });
    await page.evaluate(code);
    await page.evaluate(`let events = ${JSON.stringify(events)}`);

    page.on('console', (msg) => console.log('PAGE LOG:', msg.text()));
  });

  afterEach(async () => {
    await page.close();
  });

  afterAll(async () => {
    await browser.close();
  });

  describe('hover', () => {
    it('should trigger hover on mouseDown', { retry: 2 }, async () => {
      await page.evaluate(`
      const { Replayer } = rrweb;
      const replayer = new Replayer(events);
      replayer.pause(110); // mouseDown event is at 100
    `);

      // A fixed number of animation frames can capture either side of the
      // paused replay update, especially on a loaded CI runner.
      await page.waitForFunction(
        () => {
          const iframe = document.querySelector('iframe');
          const target = iframe?.contentDocument?.querySelector('div');
          return (
            iframe?.getAttribute('width') === '1600' &&
            iframe.getAttribute('height') === '900' &&
            target?.classList.contains(':hover') &&
            getComputedStyle(target).backgroundColor === 'rgb(255, 215, 0)'
          );
        },
        { polling: 'raf', timeout: 5_000 },
      );
      // Let the state observed above reach the screen before capturing it.
      await waitForRAF(page);

      const image = await page.screenshot();
      expect(image).toMatchImageSnapshot({
        // Keep retries on the same baseline when Vitest changes test names.
        customSnapshotIdentifier:
          'hover-test-ts-replayer-hover-should-trigger-hover-on-mouse-down-1-snap',
        failureThreshold: 40,
      });
    });
  });
});
