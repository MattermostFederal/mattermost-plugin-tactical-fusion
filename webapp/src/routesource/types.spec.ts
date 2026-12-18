import {expect, test} from '@playwright/test';

import {ISSUE_EXAMPLE} from './route_fixtures';
import PATHS from './route_source_paths.json';
import {
    MAX_LABEL_CHARS,
    MAX_REASON_CHARS,
    MAX_ROUTE_SOURCE_BYTES,
    MAX_ROUTES,
    MAX_STOPS,
    MAX_TITLE_CHARS,
    MAX_VERSION_CHARS,
    ROUTE_SOURCE_KIND,
    isRouteSourcePath,
    readRouteDocument,
    routeSourceFromBlob,
} from './types';

function withStop(stop: unknown): unknown {
    return {version: '1', routes: [{label: 'R', stops: [stop]}]};
}

function routes(count: number): unknown[] {
    return Array.from({length: count}, (_, i) => ({label: `R${i}`, stops: [{label: 'S', lat: 1, lon: 2}]}));
}

function stops(count: number): unknown[] {
    return Array.from({length: count}, (_, i) => ({label: `S${i}`, lat: 1, lon: i}));
}

test('the kind is the one the server writes', () => {
    expect(ROUTE_SOURCE_KIND).toBe('route-source');
});

test('the example in the request reads stop for stop', () => {
    const doc = readRouteDocument(ISSUE_EXAMPLE);

    expect(doc).toEqual({
        version: '7',
        title: 'QA700 / 09RQT',
        routes: [{
            label: 'A011',
            stops: [
                {label: 'FT HOOD', kind: 'position', lat: 31.134, lon: -97.775},
                {label: 'ROBERT GRA', kind: 'airport', ident: 'KGRK'},
                {label: 'RAMSTEIN', kind: 'airport', ident: 'ETAR'},
                {label: 'DHAHRAN IN', kind: 'airport', ident: 'OEDR'},
                {label: 'CAMP ARIF', kind: 'unresolved', reason: 'ambiguous'},
            ],
        }],
    });
});

test('a title is optional and unknown keys are ignored', () => {
    const doc = readRouteDocument({version: '1', extra: true, routes: [{label: 'R', more: 1, stops: [{label: 'S', lat: 0, lon: 0, note: 'x'}]}]});

    expect(doc?.title).toBe('');
    expect(doc?.routes[0].stops[0]).toEqual({label: 'S', kind: 'position', lat: 0, lon: 0});
});

test('every cap is accepted at its limit and refused one over it', () => {
    const atLimit = 'x'.repeat(MAX_LABEL_CHARS);

    expect(readRouteDocument({version: 'v'.repeat(MAX_VERSION_CHARS), routes: routes(1)})).not.toBeNull();
    expect(readRouteDocument({version: 'v'.repeat(MAX_VERSION_CHARS + 1), routes: routes(1)})).toBeNull();
    expect(readRouteDocument({version: '1', title: 't'.repeat(MAX_TITLE_CHARS), routes: routes(1)})).not.toBeNull();
    expect(readRouteDocument({version: '1', title: 't'.repeat(MAX_TITLE_CHARS + 1), routes: routes(1)})).toBeNull();
    expect(readRouteDocument({version: '1', routes: routes(MAX_ROUTES)})).not.toBeNull();
    expect(readRouteDocument({version: '1', routes: routes(MAX_ROUTES + 1)})).toBeNull();
    expect(readRouteDocument({version: '1', routes: [{label: 'R', stops: stops(MAX_STOPS)}]})).not.toBeNull();
    expect(readRouteDocument({version: '1', routes: [{label: 'R', stops: stops(MAX_STOPS + 1)}]})).toBeNull();
    expect(readRouteDocument({version: '1', routes: [{label: atLimit, stops: stops(1)}]})).not.toBeNull();
    expect(readRouteDocument({version: '1', routes: [{label: `${atLimit}x`, stops: stops(1)}]})).toBeNull();
    expect(readRouteDocument(withStop({label: atLimit, lat: 0, lon: 0}))).not.toBeNull();
    expect(readRouteDocument(withStop({label: `${atLimit}x`, lat: 0, lon: 0}))).toBeNull();
    expect(readRouteDocument(withStop({label: 'S', unresolved: 'r'.repeat(MAX_REASON_CHARS)}))).not.toBeNull();
    expect(readRouteDocument(withStop({label: 'S', unresolved: 'r'.repeat(MAX_REASON_CHARS + 1)}))).toBeNull();
});

test('text that would reorder or hide what is shown is refused', () => {
    for (const label of ['A\u202Eb', 'A\u2066b', 'A\u200Fb', 'A\nb', 'A\u0000b']) {
        expect(readRouteDocument(withStop({label, lat: 0, lon: 0})), JSON.stringify(label)).toBeNull();
    }
    expect(readRouteDocument({version: '1', title: 'x\u202Ey', routes: routes(1)})).toBeNull();
});

test('lengths are counted in characters, not code units', () => {
    const flags = '\u{1F1FA}\u{1F1F8}'.repeat(MAX_LABEL_CHARS / 2);

    expect(readRouteDocument(withStop({label: flags, lat: 0, lon: 0}))).not.toBeNull();
});

test('a stop carries exactly one way of being placed', () => {
    for (const stop of [
        {label: 'S'},
        {label: 'S', lat: 1, lon: 2, airport: 'PHNL'},
        {label: 'S', airport: 'PHNL', unresolved: 'why'},
        {label: 'S', lat: 1, lon: 2, unresolved: 'why'},
        {label: 'S', lat: 1},
        {label: 'S', lon: 2},
    ]) {
        expect(readRouteDocument(withStop(stop)), JSON.stringify(stop)).toBeNull();
    }
});

test('a position is two finite numbers on the globe', () => {
    for (const [lat, lon] of [
        [91, 0], [-91, 0], [0, 181], [0, -181], ['1', 2], [1, '2'], [Infinity, 0], [NaN, 0], [null, 0],
    ]) {
        expect(readRouteDocument(withStop({label: 'S', lat, lon})), `${lat},${lon}`).toBeNull();
    }
    expect(readRouteDocument(withStop({label: 'S', lat: 90, lon: -180}))).not.toBeNull();
});

test('an airfield is four upper-case letters', () => {
    for (const airport of ['phnl', 'PHN', 'PHNLX', 'PH1L', 7, '']) {
        expect(readRouteDocument(withStop({label: 'S', airport})), String(airport)).toBeNull();
    }
});

test('the whole document is refused for one bad part', () => {
    for (const body of [
        null,
        [],
        'text',
        {routes: routes(1)},
        {version: 7, routes: routes(1)},
        {version: '', routes: routes(1)},
        {version: '1', title: 7, routes: routes(1)},
        {version: '1', routes: []},
        {version: '1', routes: {}},
        {version: '1', routes: [{label: 'R', stops: []}]},
        {version: '1', routes: [{label: '', stops: stops(1)}]},
        {version: '1', routes: [{stops: stops(1)}]},
        {version: '1', routes: [null]},
        {version: '1', routes: [{label: 'R', stops: [null]}]},
        {version: '1', routes: [{label: 'R', stops: [{lat: 1, lon: 2}]}]},
        {version: '1', routes: [{label: 'R', stops: [{label: 'S', unresolved: ''}]}]},
    ]) {
        expect(readRouteDocument(body), JSON.stringify(body)).toBeNull();
    }
});

test('inherited keys are never read', () => {
    const inherited = Object.create({version: '1', routes: routes(1)});
    expect(readRouteDocument(inherited)).toBeNull();

    const polluted = JSON.parse('{"version":"1","routes":[{"label":"R","stops":[{"label":"S","__proto__":{"lat":1,"lon":2}}]}]}');
    expect(readRouteDocument(polluted)).toBeNull();
});

test('a source path is accepted and refused exactly where the server accepts and refuses it', () => {
    for (const {canonical} of PATHS.accepted) {
        expect(isRouteSourcePath(canonical), canonical).toBe(true);
    }
    for (const source of PATHS.refused) {
        expect(isRouteSourcePath(source), JSON.stringify(source)).toBe(false);
    }
    for (const source of PATHS.refusedByAllowList) {
        expect(isRouteSourcePath(source), `${source} is the server's allow list to refuse`).toBe(true);
    }
});

test('the source cap counts bytes, as the server does', () => {
    const prefix = '/plugins/com.example.routes/';

    expect(isRouteSourcePath(prefix + 'a'.repeat(MAX_ROUTE_SOURCE_BYTES - prefix.length))).toBe(true);
    expect(isRouteSourcePath(prefix + 'a'.repeat((MAX_ROUTE_SOURCE_BYTES - prefix.length) + 1))).toBe(false);
    expect(isRouteSourcePath(prefix + '\u00e9'.repeat(MAX_ROUTE_SOURCE_BYTES - prefix.length - 1))).toBe(false);
});

test('the plugin segment has the shape of a plugin id', () => {
    expect(isRouteSourcePath('/plugins/ab/route')).toBe(false);
    expect(isRouteSourcePath('/plugins/com example/route')).toBe(false);
    expect(isRouteSourcePath(`/plugins/${'a'.repeat(191)}/route`)).toBe(false);
});

test('the blob carries the source and nothing that is not one', () => {
    expect(routeSourceFromBlob({source: '/plugins/com.example.routes/route'})).toBe('/plugins/com.example.routes/route');
    expect(routeSourceFromBlob({source: 'https://evil.example/plugins/x/y'})).toBeNull();
    expect(routeSourceFromBlob({source: 7})).toBeNull();
    expect(routeSourceFromBlob({})).toBeNull();
    expect(routeSourceFromBlob(null)).toBeNull();
    expect(routeSourceFromBlob(Object.create({source: '/plugins/com.example.routes/route'}))).toBeNull();
});
