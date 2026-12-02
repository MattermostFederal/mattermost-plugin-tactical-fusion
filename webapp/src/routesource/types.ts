import {IDENT} from '../decorators/airport/airport';

export const ROUTE_SOURCE_KIND = 'route-source';

export const ROUTE_SOURCE_PREFIX = '/plugins/';

export const MAX_ROUTE_SOURCE_BYTES = 2048;

export const MIN_ROUTE_SOURCE_SEGMENTS = 3;

const PLUGIN_ID = /^[A-Za-z0-9._-]{3,190}$/;

const UNSHOWABLE = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

export const MAX_ROUTES = 16;

export const MAX_STOPS = 16;

export const MAX_LABEL_CHARS = 64;

export const MAX_TITLE_CHARS = 128;

export const MAX_VERSION_CHARS = 64;

export const MAX_REASON_CHARS = 128;

const MAX_LATITUDE = 90;

const MAX_LONGITUDE = 180;

export type RouteStop =
    | {label: string; kind: 'position'; lat: number; lon: number}
    | {label: string; kind: 'airport'; ident: string}
    | {label: string; kind: 'unresolved'; reason: string};

export interface Route {
    label: string;
    stops: RouteStop[];
}

export interface RouteDocument {
    version: string;
    title: string;
    routes: Route[];
}

function record(value: unknown): Record<string, unknown> | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    return value as Record<string, unknown>;
}

function own(raw: Record<string, unknown>, key: string): unknown {
    return Object.hasOwn(raw, key) ? raw[key] : undefined;
}

function codePoints(value: string): number {
    return [...value].length;
}

function boundedText(value: unknown, max: number): string | null {
    if (typeof value !== 'string' || value === '' || codePoints(value) > max || UNSHOWABLE.test(value)) {
        return null;
    }
    return value;
}

function within(value: unknown, limit: number): value is number {
    return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

function readStop(value: unknown): RouteStop | null {
    const raw = record(value);
    if (raw === null) {
        return null;
    }

    const label = boundedText(own(raw, 'label'), MAX_LABEL_CHARS);
    if (label === null) {
        return null;
    }

    const lat = own(raw, 'lat');
    const lon = own(raw, 'lon');
    const airport = own(raw, 'airport');
    const unresolved = own(raw, 'unresolved');

    const hasPosition = lat !== undefined || lon !== undefined;
    const forms = [hasPosition, airport !== undefined, unresolved !== undefined].filter(Boolean).length;
    if (forms !== 1) {
        return null;
    }

    if (hasPosition) {
        if (!within(lat, MAX_LATITUDE) || !within(lon, MAX_LONGITUDE)) {
            return null;
        }
        return {label, kind: 'position', lat, lon};
    }

    if (airport !== undefined) {
        if (typeof airport !== 'string' || !IDENT.test(airport)) {
            return null;
        }
        return {label, kind: 'airport', ident: airport};
    }

    const reason = boundedText(unresolved, MAX_REASON_CHARS);
    if (reason === null) {
        return null;
    }
    return {label, kind: 'unresolved', reason};
}

function readRoute(value: unknown): Route | null {
    const raw = record(value);
    if (raw === null) {
        return null;
    }

    const label = boundedText(own(raw, 'label'), MAX_LABEL_CHARS);
    const rawStops = own(raw, 'stops');
    if (label === null || !Array.isArray(rawStops) || rawStops.length === 0 || rawStops.length > MAX_STOPS) {
        return null;
    }

    const stops: RouteStop[] = [];
    for (const rawStop of rawStops) {
        const stop = readStop(rawStop);
        if (stop === null) {
            return null;
        }
        stops.push(stop);
    }

    return {label, stops};
}

export function readRouteDocument(body: unknown): RouteDocument | null {
    const raw = record(body);
    if (raw === null) {
        return null;
    }

    const version = boundedText(own(raw, 'version'), MAX_VERSION_CHARS);
    if (version === null) {
        return null;
    }

    const rawTitle = own(raw, 'title');
    const title = rawTitle === undefined ? '' : boundedText(rawTitle, MAX_TITLE_CHARS);
    if (title === null) {
        return null;
    }

    const rawRoutes = own(raw, 'routes');
    if (!Array.isArray(rawRoutes) || rawRoutes.length === 0 || rawRoutes.length > MAX_ROUTES) {
        return null;
    }

    const routes: Route[] = [];
    for (const rawRoute of rawRoutes) {
        const route = readRoute(rawRoute);
        if (route === null) {
            return null;
        }
        routes.push(route);
    }

    return {version, title, routes};
}

function plainSegment(segment: string): boolean {
    let decoded: string;
    try {
        decoded = decodeURIComponent(segment);
    } catch {
        return false;
    }
    return decoded !== '' && decoded !== '.' && decoded !== '..' && !(/[/\\]/).test(decoded);
}

export function isRouteSourcePath(source: string): boolean {
    if (new TextEncoder().encode(source).length > MAX_ROUTE_SOURCE_BYTES || !source.startsWith(ROUTE_SOURCE_PREFIX) || (/[\\#\p{Cc}]/u).test(source)) {
        return false;
    }

    const queryAt = source.indexOf('?');
    const path = queryAt === -1 ? source : source.slice(0, queryAt);
    const segments = path.slice(1).split('/');

    return segments.length >= MIN_ROUTE_SOURCE_SEGMENTS && PLUGIN_ID.test(segments[1]) && segments.every(plainSegment);
}

export function routeSourceFromBlob(blob: unknown): string | null {
    const raw = record(blob);
    if (raw === null) {
        return null;
    }

    const source = own(raw, 'source');
    if (typeof source !== 'string' || !isRouteSourcePath(source)) {
        return null;
    }
    return source;
}
