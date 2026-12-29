import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { serve } from './server.ts';

function listen(): Promise<{ origin: string; hits: string[]; close: () => void }> {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    hits.push(request.url ?? '');
    response.setHeader('access-control-allow-origin', '*');
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><title>other</title>');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const found = server.address();
      const port = found !== null && typeof found !== 'string' ? found.port : 0;
      resolve({ origin: `http://127.0.0.1:${port}`, hits, close: () => server.close() });
    });
  });
}

test('the page forbids every connection, and another server is never reached', async ({
  page,
  browserName,
}) => {
  const app = await serve('dist', '/ublmint/');
  const address = app.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the server has no port');
  }
  const origin = `http://127.0.0.1:${address.port}`;
  const other = await listen();
  try {
    await page.goto(`${other.origin}/control`);
    await page.evaluate(async (target) => {
      await fetch(`${target}/control-hit`);
    }, other.origin);
    expect(other.hits, 'the counter works').toContain('/control-hit');
    other.hits.length = 0;

    await page.goto(`${origin}/ublmint/`);
    const result = await page.evaluate(
      async ({ target, own }) => {
        const violations: string[] = [];
        document.addEventListener('securitypolicyviolation', (event) =>
          violations.push(event.violatedDirective),
        );
        const outcomes: string[] = [];
        const attempt = async (run: () => Promise<unknown>): Promise<void> => {
          try {
            await run();
            outcomes.push('answered');
          } catch {
            outcomes.push('blocked');
          }
        };
        await attempt(() => fetch(`${target}/fetch`));
        await attempt(() => fetch(`${target}/no-cors`, { mode: 'no-cors' }));
        await attempt(() => fetch(`${own}`));
        await attempt(
          () =>
            new Promise((resolve, reject) => {
              const socket = new WebSocket(`${target.replace('http', 'ws')}/socket`);
              socket.onopen = () => resolve(true);
              socket.onerror = () => reject(new Error('blocked'));
            }),
        );
        await attempt(
          () =>
            new Promise((resolve, reject) => {
              const source = new EventSource(`${target}/events`);
              source.onopen = () => resolve(true);
              source.onerror = () => reject(new Error('blocked'));
            }),
        );
        navigator.sendBeacon(`${target}/beacon`, 'x');
        const image = new Image();
        image.src = `${target}/image`;
        await new Promise((resolve) => setTimeout(resolve, 500));
        return { outcomes, violations };
      },
      { target: other.origin, own: `${origin}/ublmint/` },
    );
    expect(result.outcomes, browserName).toEqual([
      'blocked',
      'blocked',
      'blocked',
      'blocked',
      'blocked',
    ]);
    expect(other.hits).toEqual([]);
    expect(result.violations.length).toBeGreaterThanOrEqual(5);
  } finally {
    app.closeAllConnections();
    app.close();
    other.close();
  }
});
