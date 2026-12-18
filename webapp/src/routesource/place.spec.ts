import {expect, test} from '@playwright/test';

import {
    AIRFIELD_LOOKUP_FAILED,
    NEAR_A_POLE,
    MAX_CONCURRENT_LOOKUPS,
    NOT_AN_AIRFIELD,
    ROUTE_COLORS,
    drawsNothing,
    isDrawn,
    isUnplaced,
    placeRoutes,
    routeSourceLabel,
    routeSourceLegs,
    routeSourceMarkers,
} from './place';
import type {AirfieldLookup} from './place';
import {ISSUE_EXAMPLE, TWO_ROUTES, UNRESOLVED_ENDS} from './route_fixtures';
import {readRouteDocument} from './types';
import type {RouteDocument} from './types';

import {ROUTE_COLOR} from '../decorators/airport/route';
import {styleOf} from '../decorators/location/map/paint';

const AIRFIELDS: Record<string, {lat: number; lon: number}> = {
    KGRK: {lat: 31.0672, lon: -97.8289},
    ETAR: {lat: 49.4369, lon: 7.6003},
};

const lookup: AirfieldLookup = async (ident) => AIRFIELDS[ident] ?? 'unknown';

function read(body: unknown): RouteDocument {
    const doc = readRouteDocument(body);
    if (doc === null) {
        throw new Error('fixture does not read');
    }
    return doc;
}

test('every route color is one the map would paint', () => {
    expect(ROUTE_COLORS[0]).toBe(ROUTE_COLOR);
    for (const color of ROUTE_COLORS) {
        expect(styleOf({color}).color, color).toBe(color);
    }
});

test('airfields are placed from the airfield data, each looked up once', async () => {
    const asked: string[] = [];
    const doc = read({version: '1',
routes: [
        {label: 'A', stops: [{label: 'one', airport: 'KGRK'}, {label: 'two', airport: 'ETAR'}]},
        {label: 'B', stops: [{label: 'again', airport: 'KGRK'}, {label: 'here', lat: 0, lon: 0}]},
    ]});

    const routes = await placeRoutes(doc, async (ident) => {
        asked.push(ident);
        return lookup(ident);
    });

    expect(asked.sort()).toEqual(['ETAR', 'KGRK']);
    expect(routes[0].stops.map((stop) => stop.at)).toEqual([AIRFIELDS.KGRK, AIRFIELDS.ETAR]);
    expect(routes[1].stops[0].at).toEqual(AIRFIELDS.KGRK);
});

test('a stop that cannot be placed says why', async () => {
    const routes = await placeRoutes(read(ISSUE_EXAMPLE), lookup);

    expect(routes[0].stops.map((stop) => [stop.label, isUnplaced(stop) ? stop.reason : ''])).toEqual([
        ['FT HOOD', ''],
        ['ROBERT GRA', ''],
        ['RAMSTEIN', ''],
        ['DHAHRAN IN', NOT_AN_AIRFIELD],
        ['CAMP ARIF', 'ambiguous'],
    ]);
});

test('a lookup that fails is a stop not placed, not a failed page', async () => {
    const doc = read({version: '1', routes: [{label: 'A', stops: [{label: 'x', airport: 'KGRK'}, {label: 'y', airport: 'ETAR'}]}]});

    const failing = await placeRoutes(doc, async (ident) => (ident === 'KGRK' ? 'failed' : lookup(ident)));
    expect(failing[0].stops[0]).toEqual({label: 'x', at: null, reason: AIRFIELD_LOOKUP_FAILED});

    const throwing = await placeRoutes(doc, async () => {
        throw new Error('down');
    });
    expect(throwing[0].stops.every((stop) => isUnplaced(stop) && stop.reason === AIRFIELD_LOOKUP_FAILED)).toBe(true);
});

test('a stop beyond the map\'s reach is listed rather than drawn at the edge', async () => {
    const routes = await placeRoutes(read({version: '1', routes: [{label: 'A', stops: [{label: 'pole', lat: 89, lon: 0}, {label: 'b', lat: 0, lon: 0}]}]}), lookup);

    expect(routes[0].stops[0]).toEqual({label: 'pole', at: null, reason: NEAR_A_POLE});
    expect(isDrawn(routes[0])).toBe(false);
});

test('two routes are drawn in order, each in its own color', async () => {
    const routes = await placeRoutes(read(TWO_ROUTES), lookup);

    expect(routes.map((route) => route.color)).toEqual([ROUTE_COLORS[0], ROUTE_COLORS[1]]);
    expect(routeSourceMarkers(routes)).toHaveLength(5);
    expect(routeSourceLegs(routes).map((leg) => [leg.color, leg.rings[0].length])).toEqual([
        [ROUTE_COLORS[0], 2],
        [ROUTE_COLORS[1], 3],
    ]);
    expect(routeSourceLabel(routes)).toBe('2 routes, 5 stops placed');
});

test('unresolved ends leave the placed middle drawn', async () => {
    const routes = await placeRoutes(read(UNRESOLVED_ENDS), lookup);

    expect(routeSourceLegs(routes)).toHaveLength(1);
    expect(routeSourceLegs(routes)[0].rings[0]).toEqual([{lat: 31.134, lon: -97.775}, {lat: 26.2654, lon: 50.152}]);
});

test('a run breaks at a stop that could not be placed, never bridging it', async () => {
    const routes = await placeRoutes(read({version: '1',
routes: [{label: 'A',
stops: [
        {label: 'a', lat: 0, lon: 0},
        {label: 'b', lat: 1, lon: 1},
        {label: 'gap', unresolved: 'unknown'},
        {label: 'c', lat: 2, lon: 2},
        {label: 'd', lat: 3, lon: 3},
    ]}]}), lookup);

    expect(routeSourceLegs(routes).map((leg) => leg.rings[0].length)).toEqual([2, 2]);
});

test('a route with fewer than two placed stops is listed but not drawn', async () => {
    const routes = await placeRoutes(read({version: '1',
routes: [
        {label: 'one', stops: [{label: 'a', lat: 0, lon: 0}, {label: 'b', unresolved: 'no'}]},
    ]}), lookup);

    expect(routes).toHaveLength(1);
    expect(isDrawn(routes[0])).toBe(false);
    expect(drawsNothing(routes)).toBe(true);
    expect(routeSourceMarkers(routes)).toEqual([]);
    expect(routeSourceLegs(routes)).toEqual([]);
    expect(routeSourceLabel(routes)).toBe('0 routes, 0 stops placed');
});

test('the label counts one of each in the singular', async () => {
    const routes = await placeRoutes(read({version: '1',
routes: [
        {label: 'one', stops: [{label: 'a', lat: 0, lon: 0}, {label: 'b', lat: 1, lon: 1}]},
        {label: 'two', stops: [{label: 'c', lat: 0, lon: 0}]},
    ]}), lookup);

    expect(routeSourceLabel(routes)).toBe('1 route, 2 stops placed');
});

test('airfields are looked up a few at a time, never all at once', async () => {
    const idents = ['KAAA', 'KBBB', 'KCCC', 'KDDD', 'KEEE', 'KFFF', 'KGGG', 'KHHH', 'KIII'];
    const doc = read({version: '1', routes: [{label: 'A', stops: idents.map((airport) => ({label: airport, airport}))}]});
    let inFlight = 0;
    let most = 0;

    const routes = await placeRoutes(doc, async () => {
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight--;
        return {lat: 1, lon: 1};
    });

    expect(most).toBe(MAX_CONCURRENT_LOOKUPS);
    expect(routes[0].stops.every((stop) => stop.at !== null)).toBe(true);
});
