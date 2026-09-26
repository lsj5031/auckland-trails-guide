import '@testing-library/jest-dom/vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The app loads trail data from static JSON in public/. jsdom tests have no
// dev server, so stub fetch to serve those files straight from disk. Any other
// fetch falls through to Node's real implementation.
function jsonResponse(filePath: string): Response {
  if (!existsSync(filePath)) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(readFileSync(filePath, 'utf8'), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function serve(rawUrl: string): Response | null {
  // Ignore cache-busting query strings appended by trail-repository.
  const url = rawUrl.split('?')[0];
  if (url === '/trail-summaries.json') {
    return jsonResponse(resolve('public/trail-summaries.json'));
  }
  const trailMatch = url.match(/^\/trails\/([^/]+)\.json$/);
  if (trailMatch) {
    const id = trailMatch[1];
    // Match the exact filename so the stub behaves like a case-sensitive HTTP
    // server even on case-insensitive filesystems (macOS).
    const files = readdirSync(resolve('public/trails'));
    if (files.includes(`${id}.json`)) {
      return jsonResponse(resolve(`public/trails/${id}.json`));
    }
    return new Response('Not found', { status: 404 });
  }
  return null;
}

const realFetch = globalThis.fetch;

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
  const served = serve(url);
  if (served) {
    return Promise.resolve(served);
  }
  if (realFetch) {
    return realFetch(input as RequestInfo, init);
  }
  return Promise.reject(new Error(`fetch not stubbed for ${url}`));
}) as typeof fetch;
