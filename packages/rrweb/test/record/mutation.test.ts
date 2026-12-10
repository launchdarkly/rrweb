/**
 * @vitest-environment jsdom
 */

import * as fs from 'fs';
import * as path from 'path';
import { vi } from 'vitest';

import {
  assertSnapshot,
  getServerURL,
  ISuite,
  launchPuppeteer,
  startServer,
  waitForRAF,
} from '../utils';
import {
  EventType,
  eventWithTime,
  IncrementalSource,
  listenerHandler,
} from '@rrweb/types';
import { recordOptions } from '../../src/types';

interface IWindow extends Window {
  rrweb: {
    record: (
      options: recordOptions<eventWithTime>,
    ) => listenerHandler | undefined;
    addCustomEvent<T>(tag: string, payload: T): void;
  };
  emit: (e: eventWithTime) => undefined;
}

describe('mutation', () => {
  vi.setConfig({ testTimeout: 100_000 });
  let code: ISuite['code'];
  let page: ISuite['page'];
  let browser: ISuite['browser'];
  let server: ISuite['server'];
  let serverURL: ISuite['serverURL'];
  let events: ISuite['events'];

  beforeAll(async () => {
    server = await startServer();
    serverURL = getServerURL(server);
    browser = await launchPuppeteer();

    const bundlePath = path.resolve(__dirname, '../../dist/rrweb.umd.cjs');
    code = fs.readFileSync(bundlePath, 'utf8');
  });

  afterEach(async () => {
    await page.close();
  });

  afterAll(async () => {
    await server.close();
    await browser.close();
  });

  const setup = async (htmlfile, sanitizerMode?: 'sanitize' | 'throw') => {
    page = await browser.newPage();
    page.on('console', (msg) => {
      console.log(msg.text());
    });

    await page.goto(`${serverURL}/html/${htmlfile}`);
    await page.addScriptTag({
      path: path.resolve(__dirname, '../../dist/rrweb.umd.cjs'),
    });
    await waitForRAF(page);
    events = [];

    await page.exposeFunction('emit', (e: eventWithTime) => {
      if (e.type === EventType.DomContentLoaded || e.type === EventType.Load) {
        return;
      }
      events.push(e);
    });

    page.on('console', (msg) => console.log('PAGE LOG:', msg.text()));

    await page.evaluate((mode) => {
      const { record } = (window as unknown as IWindow).rrweb;
      const options: recordOptions<eventWithTime> = {
        emit: (window as unknown as IWindow).emit,
        // The fork defaults to highlight-block; these upstream fixtures use rr-block.
        blockClass: 'rr-block',
        slimDOMOptions: {
          comment: true,
        },
      };
      if (mode === 'sanitize') {
        options.sanitizeUrl = (url: string) => `sanitized:${url}`;
      } else if (mode === 'throw') {
        options.sanitizeUrl = () => {
          throw new Error('sanitize failed');
        };
      }
      record(options);
    }, sanitizerMode);

    await waitForRAF(page);
  };

  const mutateHref = async () => {
    await page.evaluate(() => {
      const link = document.createElement('a');
      link.id = 'sanitize-url-mutation';
      document.body.append(link);
    });
    await waitForRAF(page);
    events = [];

    const expectedUrl = await page.evaluate(() => {
      const link = document.getElementById(
        'sanitize-url-mutation',
      ) as HTMLAnchorElement;
      link.setAttribute('href', '/private?query=secret');
      return link.href;
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (event) =>
        event.type === EventType.IncrementalSnapshot &&
        event.data.source === IncrementalSource.Mutation,
    );
    return { expectedUrl, serializedMutations: JSON.stringify(mutations) };
  };

  it('add elements all at once', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      d1.id = 'd1';
      const s1 = document.createElement('span');
      d1.append(s1);
      const d2 = document.createElement('div');
      d2.id = 'd2';
      const s2 = document.createElement('span');
      d2.append(s2);
      const d3 = document.createElement('div');
      d3.id = 'd3';
      const s3 = document.createElement('span');
      d3.append(s3);

      d1.append(d2);
      d1.append(d3);
      document.body.append(d1);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('add root first', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      d1.id = 'd1';
      const s1 = document.createElement('span');
      d1.append(s1);
      document.body.append(d1);
      const d2 = document.createElement('div');
      d2.id = 'd2';
      const s2 = document.createElement('span');
      d2.append(s2);
      const d3 = document.createElement('div');
      d3.id = 'd3';
      const s3 = document.createElement('span');
      d3.append(s3);

      d1.append(d2);
      d1.append(d3);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );

    // assert has same output as previous test despite difference in way elements are added to DOM
    //await assertSnapshot(mutations, 'mutation.test.ts.mutation.add_elements_all_at_once');

    await assertSnapshot(mutations, true);
  });

  it('ignored firstchild comment', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      document.body.append(d1);
      const c1 = document.createComment('slimdom ignored');
      const siblingDiv = document.createElement('div');
      d1.append(c1);
      d1.append(siblingDiv);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('ignored middlechild comment', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      document.body.append(d1);
      const c1 = document.createComment('slimdom ignored');
      const siblingDiv = document.createElement('div');
      const siblingDiv2 = document.createElement('div');
      d1.append(siblingDiv);
      d1.append(c1);
      d1.append(siblingDiv2);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('ignored endchild comment', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      document.body.append(d1);
      const c1 = document.createComment('slimdom ignored');
      const siblingDiv = document.createElement('div');
      d1.append(siblingDiv);
      d1.append(c1);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('blocked firstchild element', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      document.body.append(d1);
      const b1 = document.createElement('div');
      b1.className = 'rr-block';
      b1.append(document.createElement('div')); // shouldn't show up
      b1.append(document.createElement('div')); // shouldn't show up
      const siblingDiv = document.createElement('div');
      d1.append(b1);
      d1.append(siblingDiv);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('blocked middlechild element', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      document.body.append(d1);
      const b1 = document.createElement('div');
      b1.className = 'rr-block';
      b1.append(document.createElement('div')); // shouldn't show up
      b1.append(document.createElement('div')); // shouldn't show up
      const siblingDiv = document.createElement('div');
      const siblingDiv2 = document.createElement('div');
      d1.append(siblingDiv);
      d1.append(b1);
      d1.append(siblingDiv2);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('blocked endchild element', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      const d1 = document.createElement('div');
      document.body.append(d1);
      const b1 = document.createElement('div');
      b1.className = 'rr-block';
      b1.append(document.createElement('div')); // shouldn't show up
      b1.append(document.createElement('div')); // shouldn't show up
      const siblingDiv = document.createElement('div');
      d1.append(siblingDiv);
      d1.append(b1);
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('siblings added in idleCallback', async () => {
    await setup('mutation.html');
    await page.evaluate(() => {
      document.body.childNodes.forEach((cn) => document.body.removeChild(cn)); // clear out text nodes created by server
      document.body.prepend(document.createElement('div'));
      requestAnimationFrame(() => {
        //rrweb.freezePage();
        document.body.prepend(document.createElement('div'));
        document.body.append(document.createElement('div'));
      });
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (e) => e.type === EventType.IncrementalSnapshot,
    );
    await assertSnapshot(mutations, true);
  });

  it('ignored firstchild comment already there', async () => {
    await setup('mutation-already-there.html');
    await page.evaluate(() => {
      const siblingDiv = document.createElement('div');
      document.getElementById('with-comment').append(siblingDiv);
    });
    await waitForRAF(page);
    const mutations = events.filter((e) =>
      [EventType.IncrementalSnapshot, EventType.FullSnapshot].includes(e.type),
    );
    await assertSnapshot(mutations, true);
  });

  it('ignored middlechild comment already there', async () => {
    await setup('mutation-already-there.html');
    await page.evaluate(() => {
      const siblingDiv = document.createElement('div');
      const siblingDiv2 = document.createElement('div');
      document
        .getElementById('with-comment')
        .insertAdjacentElement('afterbegin', siblingDiv);
      document.getElementById('with-comment').append(siblingDiv2);
    });
    await waitForRAF(page);
    const mutations = events.filter((e) =>
      [EventType.IncrementalSnapshot, EventType.FullSnapshot].includes(e.type),
    );
    await assertSnapshot(mutations, true);
  });

  it('ignored endchild comment already there', async () => {
    await setup('mutation-already-there.html');
    await page.evaluate(() => {
      const siblingDiv = document.createElement('div');
      document
        .getElementById('with-comment')
        .insertAdjacentElement('afterbegin', siblingDiv);
    });
    await waitForRAF(page);
    const mutations = events.filter((e) =>
      [EventType.IncrementalSnapshot, EventType.FullSnapshot].includes(e.type),
    );
    await assertSnapshot(mutations, true);
  });

  it('blocked firstchild element already there', async () => {
    await setup('mutation-already-there.html');
    await page.evaluate(() => {
      const d1 = document.getElementById('with-blocked');
      const b1 = d1.querySelector('.rr-block');
      b1.append(document.createElement('div')); // shouldn't show up
      b1.append(document.createElement('div')); // shouldn't show up
      const siblingDiv = document.createElement('div');
      d1.append(siblingDiv);
    });
    await waitForRAF(page);
    const mutations = events.filter((e) =>
      [EventType.IncrementalSnapshot, EventType.FullSnapshot].includes(e.type),
    );
    await assertSnapshot(mutations, true);
  });

  it('blocked middlechild element already there', async () => {
    await setup('mutation-already-there.html');
    await page.evaluate(() => {
      const d1 = document.getElementById('with-blocked');
      const b1 = d1.querySelector('.rr-block');
      b1.append(document.createElement('div')); // shouldn't show up
      b1.append(document.createElement('div')); // shouldn't show up
      const siblingDiv = document.createElement('div');
      const siblingDiv2 = document.createElement('div');
      d1.insertAdjacentElement('afterbegin', siblingDiv);
      d1.append(siblingDiv2);
    });
    await waitForRAF(page);
    const mutations = events.filter((e) =>
      [EventType.IncrementalSnapshot, EventType.FullSnapshot].includes(e.type),
    );
    await assertSnapshot(mutations, true);
  });

  it('blocked endchild element already there', async () => {
    await setup('mutation-already-there.html');
    await page.evaluate(() => {
      const d1 = document.getElementById('with-blocked');
      const b1 = d1.querySelector('.rr-block');
      b1.append(document.createElement('div')); // shouldn't show up
      b1.append(document.createElement('div')); // shouldn't show up
      const siblingDiv = document.createElement('div');
      d1.insertAdjacentElement('afterbegin', siblingDiv);
    });
    await waitForRAF(page);
    const mutations = events.filter((e) =>
      [EventType.IncrementalSnapshot, EventType.FullSnapshot].includes(e.type),
    );
    await assertSnapshot(mutations, true);
  });

  it('sanitizes URL attributes in mutations', async () => {
    await setup('mutation.html', 'sanitize');
    const { expectedUrl, serializedMutations } = await mutateHref();

    expect(serializedMutations).toContain(`sanitized:${expectedUrl}`);
  });

  it('preserves data and background mutations on unsupported elements', async () => {
    await setup('mutation.html', 'sanitize');
    await page.evaluate(() => {
      const div = document.createElement('div');
      div.id = 'non-url-data';
      const span = document.createElement('span');
      span.id = 'non-url-background';
      document.body.append(div, span);
    });
    await waitForRAF(page);
    events = [];

    await page.evaluate(() => {
      document
        .getElementById('non-url-data')
        ?.setAttribute('data', '/private?key=secret');
      document
        .getElementById('non-url-background')
        ?.setAttribute('background', '/background.png?key=secret');
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (event) =>
        event.type === EventType.IncrementalSnapshot &&
        event.data.source === IncrementalSource.Mutation,
    );
    const serializedMutations = JSON.stringify(mutations);

    expect(serializedMutations).toContain('"data":"/private?key=secret"');
    expect(serializedMutations).toContain(
      '"background":"/background.png?key=secret"',
    );
  });

  it('uses an empty URL attribute when mutation sanitization throws', async () => {
    await setup('mutation.html', 'throw');
    const { serializedMutations } = await mutateHref();

    expect(serializedMutations).toContain('"href":""');
  });

  it('preserves removed URL attributes when mutation sanitization is set', async () => {
    await setup('mutation.html', 'sanitize');
    await page.evaluate(() => {
      const link = document.createElement('a');
      link.id = 'sanitize-url-removal';
      link.setAttribute('href', '/private?query=secret');
      document.body.append(link);
    });
    await waitForRAF(page);
    events = [];

    await page.evaluate(() => {
      document.getElementById('sanitize-url-removal')?.removeAttribute('href');
    });
    await waitForRAF(page);
    const mutations = events.filter(
      (event) =>
        event.type === EventType.IncrementalSnapshot &&
        event.data.source === IncrementalSource.Mutation,
    );

    expect(JSON.stringify(mutations)).toContain('"href":null');
  });

  it('preserves mutation URL attributes without a sanitizer', async () => {
    await setup('mutation.html');
    const { expectedUrl, serializedMutations } = await mutateHref();

    expect(serializedMutations).toContain(expectedUrl);
    expect(serializedMutations).not.toContain(`sanitized:${expectedUrl}`);
  });
});
