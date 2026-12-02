import type {RouteDocument, RouteStop} from './types';

import {request} from '../decorators/airport/airport';
import {positionPayload} from '../decorators/airport/map';
import {ROUTE_COLOR, legsThrough} from '../decorators/airport/route';
import type {RoutePoint} from '../decorators/airport/route';
import type {MapMarker} from '../decorators/location/map/overlay';
import type {MapShape} from '../decorators/location/map/paint';
import {isRenderable} from '../decorators/location/map/span';

export const ROUTE_COLORS: readonly string[] = [ROUTE_COLOR, '#1c58d9', '#c43c3c', '#2f8a3d', '#8a4fbf', '#0f7f86', '#c2569c', '#5f6b7a'];

export const NOT_AN_AIRFIELD = 'Not in this plugin\'s airfield data';

export const AIRFIELD_LOOKUP_FAILED = 'The airfield could not be looked up';

export const NEAR_A_POLE = 'Too near a pole to draw on this map';

export const MAX_CONCURRENT_LOOKUPS = 4;

export type AirfieldAnswer = RoutePoint | 'unknown' | 'failed';

export type AirfieldLookup = (ident: string) => Promise<AirfieldAnswer>;

export type PlacedStop =
    | {label: string; at: RoutePoint}
    | {label: string; at: null; reason: string};

export type UnplacedStop = Extract<PlacedStop, {at: null}>;

export interface PlacedRoute {
    label: string;
    color: string;
    stops: PlacedStop[];
}

export const lookupAirfield: AirfieldLookup = async (ident) => {
    const answer = await request({key: 'icao', code: ident});
    if (answer.status !== 'ready' || answer.data === null) {
        return 'failed';
    }
    if (!answer.data.found || !answer.data.coordinate) {
        return 'unknown';
    }

    const coord = positionPayload(answer.data.coordinate)?.coord;
    if (!coord) {
        return 'unknown';
    }
    return {lat: coord.lat.decimal, lon: coord.lon.decimal};
};

export function isUnplaced(stop: PlacedStop): stop is UnplacedStop {
    return stop.at === null;
}

function onTheMap(label: string, point: RoutePoint): PlacedStop {
    if (!isRenderable(point.lat)) {
        return {label, at: null, reason: NEAR_A_POLE};
    }
    return {label, at: point};
}

function placeStop(stop: RouteStop, airfields: ReadonlyMap<string, AirfieldAnswer>): PlacedStop {
    if (stop.kind === 'position') {
        return onTheMap(stop.label, {lat: stop.lat, lon: stop.lon});
    }
    if (stop.kind === 'unresolved') {
        return {label: stop.label, at: null, reason: stop.reason};
    }

    const found = airfields.get(stop.ident) ?? 'failed';
    if (found === 'unknown') {
        return {label: stop.label, at: null, reason: NOT_AN_AIRFIELD};
    }
    if (found === 'failed') {
        return {label: stop.label, at: null, reason: AIRFIELD_LOOKUP_FAILED};
    }
    return onTheMap(stop.label, found);
}

async function lookUpAll(idents: readonly string[], lookup: AirfieldLookup): Promise<Map<string, AirfieldAnswer>> {
    const answers = new Map<string, AirfieldAnswer>();
    let next = 0;

    const worker = async () => {
        while (next < idents.length) {
            const ident = idents[next++];
            answers.set(ident, await lookup(ident).catch(() => 'failed' as const)); // eslint-disable-line no-await-in-loop
        }
    };

    await Promise.all(Array.from({length: Math.min(MAX_CONCURRENT_LOOKUPS, idents.length)}, worker));
    return answers;
}

export async function placeRoutes(doc: RouteDocument, lookup: AirfieldLookup = lookupAirfield): Promise<PlacedRoute[]> {
    const idents = new Set<string>();
    for (const route of doc.routes) {
        for (const stop of route.stops) {
            if (stop.kind === 'airport') {
                idents.add(stop.ident);
            }
        }
    }

    const airfields = await lookUpAll([...idents], lookup);

    return doc.routes.map((route, index) => ({
        label: route.label,
        color: ROUTE_COLORS[index % ROUTE_COLORS.length],
        stops: route.stops.map((stop) => placeStop(stop, airfields)),
    }));
}

export function placedPoints(route: PlacedRoute): RoutePoint[] {
    return route.stops.flatMap((stop) => (stop.at === null ? [] : [stop.at]));
}

export function isDrawn(route: PlacedRoute): boolean {
    return placedPoints(route).length >= 2;
}

export function routeSourceMarkers(routes: readonly PlacedRoute[]): MapMarker[] {
    return routes.filter(isDrawn).flatMap((route) => placedPoints(route).map((point) => ({...point, color: route.color})));
}

export function routeSourceLegs(routes: readonly PlacedRoute[]): MapShape[] {
    return routes.filter(isDrawn).flatMap((route) => legsThrough(route.stops.map((stop) => stop.at), route.color));
}

export function drawsNothing(routes: readonly PlacedRoute[]): boolean {
    return !routes.some(isDrawn);
}

export function routeSourceLabel(routes: readonly PlacedRoute[]): string {
    const drawn = routes.filter(isDrawn);
    const stops = drawn.reduce((n, route) => n + placedPoints(route).length, 0);
    return `${drawn.length} route${drawn.length === 1 ? '' : 's'}, ${stops} stop${stops === 1 ? '' : 's'} placed`;
}
