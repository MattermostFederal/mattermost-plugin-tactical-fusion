import {expect, test} from '@playwright/test';

import {DEFAULT_TIMEOUT_MS, MAX_BODY_BYTES, _setFetchTimeoutForTesting, fetchRouteSource, routeSourceUrl} from './client';
import {TWO_ROUTES} from './route_fixtures';

const SOURCE = '/plugins/com.example.routes/route?card=7';

type Fetch = typeof globalThis.fetch;

const realFetch = globalThis.fetch;

let requests: Array<{url: string; init?: RequestInit}> = [];

function answer(reply: (url: string) => Response | Promise<Response>): void {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({url: String(input), init});
        return reply(String(input));
    }) as Fetch;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', ...headers}});
}

test.beforeEach(() => {
    requests = [];
});

test.afterEach(() => {
    globalThis.fetch = realFetch;
    _setFetchTimeoutForTesting(DEFAULT_TIMEOUT_MS);
    delete (globalThis as {window?: unknown}).window;
});

test('a source is fetched as the reader, same-origin, never following a redirect', async () => {
    answer(() => json(TWO_ROUTES));

    const got = await fetchRouteSource(SOURCE);

    expect(got.status).toBe('ready');
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(SOURCE);
    expect(requests[0].init).toMatchObject({
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: {'X-Requested-With': 'XMLHttpRequest'},
    });
});

test('a 404 is the page saying there is no map', async () => {
    answer(() => json({}, 404));

    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'missing'});
});

test('any other failure is a failure, not a document', async () => {
    answer(() => json({}, 500));
    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'failed'});

    answer(() => {
        throw new TypeError('network');
    });
    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'failed'});
});

test('a source that never answers times out as a failure', async () => {
    _setFetchTimeoutForTesting(20);
    globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as Fetch;

    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'failed'});
});

test('a caller can cancel the fetch', async () => {
    const controller = new AbortController();
    globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as Fetch;

    const pending = fetchRouteSource(SOURCE, controller.signal);
    controller.abort();

    expect(await pending).toEqual({status: 'failed'});
});

for (const body of ['not json', '{"version":"1"}', '[]']) {
    test(`a body that is not a route document is unreadable: ${body}`, async () => {
        answer(() => json(body));
        expect(await fetchRouteSource(SOURCE)).toEqual({status: 'unreadable'});
    });
}

test('a body over the cap is unreadable, whether or not it says so up front', async () => {
    const padding = ' '.repeat(MAX_BODY_BYTES);

    answer(() => json(`${JSON.stringify(TWO_ROUTES)}${padding}`));
    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'unreadable'});

    answer(() => json(TWO_ROUTES, 200, {'Content-Length': String(MAX_BODY_BYTES + 1)}));
    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'unreadable'});
});

test('a source the page refuses is never fetched', async () => {
    answer(() => json(TWO_ROUTES));

    const refused = ['https://evil.example/plugins/a/b', '/plugins/a/../b', '/api/v4/users/me'];

    for (const source of refused) {
        expect(routeSourceUrl(source), source).toBeNull();
    }
    expect(await Promise.all(refused.map((source) => fetchRouteSource(source)))).toEqual(refused.map(() => ({status: 'unreadable'})));
    expect(requests).toHaveLength(0);
});

function streamOf(bytes: number): ReadableStream<Uint8Array> {
    const chunk = new Uint8Array(16 * 1024).fill(0x20);
    let sent = 0;
    return new ReadableStream({
        pull(controller) {
            if (sent >= bytes) {
                controller.close();
                return;
            }
            controller.enqueue(chunk);
            sent += chunk.byteLength;
        },
    });
}

test('a streamed body over the cap is unreadable without being read to the end', async () => {
    answer(() => new Response(streamOf(MAX_BODY_BYTES * 4), {status: 200}));

    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'unreadable'});
});

test('a Content-Length that is not a number is ignored and the body is measured instead', async () => {
    answer(() => json(TWO_ROUTES, 200, {'Content-Length': '1e999'}));

    expect((await fetchRouteSource(SOURCE)).status).toBe('ready');
});

test('a fetch already canceled is never sent', async () => {
    answer(() => json(TWO_ROUTES));
    const controller = new AbortController();
    controller.abort();

    expect(await fetchRouteSource(SOURCE, controller.signal)).toEqual({status: 'failed'});
    expect(requests).toHaveLength(0);
});

test('a subpath install fetches under its subpath', () => {
    (globalThis as {window?: unknown}).window = {basename: '/mattermost', location: {origin: 'https://mm.example'}};

    expect(routeSourceUrl(SOURCE)).toBe(`/mattermost${SOURCE}`);
});

test('a basename that would make the source leave the origin is refused', async () => {
    answer(() => json(TWO_ROUTES));
    (globalThis as {window?: unknown}).window = {basename: '/', location: {origin: 'https://mm.example'}};

    expect(routeSourceUrl(SOURCE)).toBeNull();
    expect(await fetchRouteSource(SOURCE)).toEqual({status: 'unreadable'});
    expect(requests).toHaveLength(0);
});

test('an origin the URL parser rejects refuses the source rather than throwing', () => {
    (globalThis as {window?: unknown}).window = {basename: '', location: {origin: 'null'}};

    expect(routeSourceUrl(SOURCE)).toBeNull();
});
