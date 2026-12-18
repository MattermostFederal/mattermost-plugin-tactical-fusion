import {readRouteDocument, isRouteSourcePath} from './types';
import type {RouteDocument} from './types';

import {siteBasename} from '../plugin_url';

export const MAX_BODY_BYTES = 256 * 1024;

export const DEFAULT_TIMEOUT_MS = 10_000;

const HTTP_NOT_FOUND = 404;

const DECIMAL = /^\d+$/;

export type RouteSourceAnswer =
    | {status: 'ready'; doc: RouteDocument}
    | {status: 'missing'}
    | {status: 'unreadable'}
    | {status: 'failed'};

let fetchTimeoutMs = DEFAULT_TIMEOUT_MS;

export function routeSourceUrl(source: string): string | null {
    if (!isRouteSourcePath(source)) {
        return null;
    }

    const url = `${siteBasename()}${source}`;
    if (typeof window === 'undefined') {
        return url;
    }

    try {
        return new URL(url, window.location.origin).origin === window.location.origin ? url : null;
    } catch {
        return null;
    }
}

function declaresTooMuch(response: Response): boolean {
    const declared = response.headers.get('Content-Length');
    return declared !== null && DECIMAL.test(declared) && Number(declared) > MAX_BODY_BYTES;
}

async function readCapped(response: Response): Promise<string | null> {
    if (response.body === null) {
        return '';
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    for (;;) {
        const {done, value} = await reader.read(); // eslint-disable-line no-await-in-loop
        if (done) {
            break;
        }
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
            await reader.cancel(); // eslint-disable-line no-await-in-loop
            return null;
        }
        chunks.push(value);
    }

    const bytes = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
}

function readBody(text: string): RouteSourceAnswer {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return {status: 'unreadable'};
    }

    const doc = readRouteDocument(parsed);
    return doc === null ? {status: 'unreadable'} : {status: 'ready', doc};
}

export async function fetchRouteSource(source: string, signal?: AbortSignal): Promise<RouteSourceAnswer> {
    const url = routeSourceUrl(source);
    if (url === null) {
        return {status: 'unreadable'};
    }
    if (signal?.aborted) {
        return {status: 'failed'};
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), fetchTimeoutMs);
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel);

    try {
        const response = await fetch(url, {
            credentials: 'same-origin',
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
            headers: {'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json'},
        });

        if (response.status === HTTP_NOT_FOUND) {
            return {status: 'missing'};
        }
        if (!response.ok) {
            return {status: 'failed'};
        }
        if (declaresTooMuch(response)) {
            return {status: 'unreadable'};
        }

        const text = await readCapped(response);
        return text === null ? {status: 'unreadable'} : readBody(text);
    } catch {
        return {status: 'failed'};
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

export function _setFetchTimeoutForTesting(ms: number): void { // eslint-disable-line no-underscore-dangle, @typescript-eslint/naming-convention
    fetchTimeoutMs = ms;
}
