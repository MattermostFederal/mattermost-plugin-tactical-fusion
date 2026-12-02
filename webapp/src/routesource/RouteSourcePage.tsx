import React, {useEffect, useRef, useState} from 'react';

import {fetchRouteSource} from './client';
import type {RouteSourceAnswer} from './client';
import type {PlacedRoute} from './place';
import {drawsNothing, isDrawn, isUnplaced, placeRoutes} from './place';
import {RouteSourceMap} from './RouteSourceMap';
import type {RouteDocument} from './types';
import {useRouteChange} from './use_route_version';

import {openingCamera} from '../decorators/location/map/camera';
import {pageLayout} from '../page/layout';

export const ROUTE_LOADING = 'Loading the route.';

export const ROUTE_MISSING = 'There is no map here.';

export const ROUTE_UNREADABLE = 'This route could not be shown.';

export const ROUTE_FAILED = 'The route could not be loaded.';

export const ROUTE_UNDRAWN = 'No route here has two stops that could be placed.';

export const ROUTE_NEWER = 'This route has a newer version.';

export const ROUTE_GONE = 'This route is no longer available.';

export const ROUTE_NEWER_UNREADABLE = 'The newer version could not be shown.';

export const ROUTE_NEWER_FAILED = 'The newer version could not be loaded.';

export const ROUTE_NOT_DRAWN = 'not drawn';

export const ROUTES_REGION = 'Routes';

const stops = {margin: '4px 0 0', paddingLeft: 20};

const styles = {
    ...pageLayout,
    bar: {...pageLayout.bar, flexDirection: 'column', alignItems: 'stretch', maxHeight: '40vh', overflowY: 'auto'},
    title: {margin: 0, fontSize: 14, fontWeight: 600},
    notice: {display: 'flex', alignItems: 'baseline', gap: 8, fontWeight: 600},
    legend: {display: 'flex', flexWrap: 'wrap', gap: '8px 24px'},
    route: {minWidth: 160},
    routeLabel: {display: 'inline', margin: 0, fontSize: 13, fontWeight: 600},
    swatch: {display: 'inline-block', width: 10, height: 10, borderRadius: 2, marginRight: 6},
    stops,
    unplaced: {...stops, listStyle: 'none', opacity: 0.8},
    dim: {opacity: 0.7, fontWeight: 400},
} satisfies Record<string, React.CSSProperties>;

type Failure = Exclude<RouteSourceAnswer, {status: 'ready'}>['status'];

interface Shown {
    doc: RouteDocument;
    routes: PlacedRoute[];
    loadedAt: number;
}

const FIRST_LOAD_FAILED: Record<Failure, string> = {
    missing: ROUTE_MISSING,
    unreadable: ROUTE_UNREADABLE,
    failed: ROUTE_FAILED,
};

const RELOAD_FAILED: Record<Failure, string> = {
    missing: ROUTE_GONE,
    unreadable: ROUTE_NEWER_UNREADABLE,
    failed: ROUTE_NEWER_FAILED,
};

const RouteLegend: React.FC<{routes: readonly PlacedRoute[]}> = ({routes}) => (
    <div
        style={styles.legend}
        data-testid='route-legend'
    >
        {routes.map((route, index) => {
            const unplaced = route.stops.filter(isUnplaced);
            return (
                <div
                    key={`${index}-${route.label}`}
                    style={styles.route}
                    data-testid='route-legend-entry'
                >
                    <span
                        aria-hidden={true}
                        style={{...styles.swatch, background: route.color}}
                    />
                    <h3 style={styles.routeLabel}>{route.label}</h3>
                    {isDrawn(route) ? null : <span style={styles.dim}>{` (${ROUTE_NOT_DRAWN})`}</span>}
                    <ol style={styles.stops}>
                        {route.stops.map((stop, at) => (
                            <li key={`${at}-${stop.label}`}>{stop.label}</li>
                        ))}
                    </ol>
                    {unplaced.length === 0 ? null : (
                        <ul
                            style={styles.unplaced}
                            aria-label={`Not placed on ${route.label}`}
                            data-testid='route-unplaced'
                        >
                            {unplaced.map((stop, at) => (
                                <li key={`${at}-${stop.label}`}>{`${stop.label}: ${stop.reason}`}</li>
                            ))}
                        </ul>
                    )}
                </div>
            );
        })}
    </div>
);

export const RouteSourcePage: React.FC<{source: string}> = ({source}) => {
    const [shown, setShown] = useState<Shown | null>(null);
    const [failure, setFailure] = useState<Failure | null>(null);
    const [loading, setLoading] = useState(true);
    const [generation, setGeneration] = useState(0);
    const bar = useRef<HTMLDivElement | null>(null);
    const focusAfterReload = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);

        const load = async () => {
            try {
                const answer = await fetchRouteSource(source, controller.signal);
                if (controller.signal.aborted) {
                    return;
                }
                if (answer.status !== 'ready') {
                    setFailure(answer.status);
                    return;
                }

                const routes = await placeRoutes(answer.doc);
                if (!controller.signal.aborted) {
                    setShown({doc: answer.doc, routes, loadedAt: Date.now()});
                    setFailure(null);
                }
            } catch {
                if (!controller.signal.aborted) {
                    setFailure('failed');
                }
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };
        load();

        return () => controller.abort();
    }, [source, generation]);

    useEffect(() => {
        if (focusAfterReload.current && !loading) {
            focusAfterReload.current = false;
            bar.current?.focus();
        }
    }, [loading]);

    const change = useRouteChange(source, shown?.doc.version ?? null, shown?.loadedAt ?? 0);

    const reload = () => {
        focusAfterReload.current = true;
        setGeneration((n) => n + 1);
    };

    if (shown === null) {
        return (
            <div style={styles.root}>
                <p
                    role='status'
                    style={styles.empty}
                    data-testid='route-message'
                >
                    {loading || failure === null ? ROUTE_LOADING : FIRST_LOAD_FAILED[failure]}
                </p>
            </div>
        );
    }

    let notice: React.ReactNode = null;
    if (failure !== null && !loading) {
        notice = <span>{RELOAD_FAILED[failure]}</span>;
    } else if (change === 'gone') {
        notice = <span>{ROUTE_GONE}</span>;
    }

    return (
        <div style={styles.root}>
            {drawsNothing(shown.routes) ? (
                <p
                    style={styles.empty}
                    data-testid='route-message'
                >
                    {ROUTE_UNDRAWN}
                </p>
            ) : (
                <div style={styles.map}>
                    <RouteSourceMap
                        routes={shown.routes}
                        openAt={openingCamera() ?? undefined}
                    />
                </div>
            )}
            <div
                ref={bar}
                role='region'
                aria-label={ROUTES_REGION}
                tabIndex={0}
                style={styles.bar}
            >
                <div
                    role='status'
                    style={styles.notice}
                    data-testid='route-notice'
                >
                    {notice}
                    {change === 'newer' ? (
                        <>
                            <span data-testid='route-newer'>{ROUTE_NEWER}</span>
                            <button
                                type='button'
                                disabled={loading}
                                onClick={reload}
                            >
                                {'Reload'}
                            </button>
                        </>
                    ) : null}
                </div>
                {shown.doc.title === '' ? null : <h2 style={styles.title}>{shown.doc.title}</h2>}
                <RouteLegend routes={shown.routes}/>
            </div>
        </div>
    );
};
