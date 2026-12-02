import type {Locator, Page} from '@playwright/test';
import React from 'react';

import {AIRFIELD_LOOKUP_FAILED, NOT_AN_AIRFIELD} from './place';
import {ISSUE_EXAMPLE, TWO_ROUTES, UNRESOLVED_ENDS} from './route_fixtures';
import RouteSourceHarness from './RouteSourceHarness';
import {
    ROUTE_FAILED,
    ROUTE_GONE,
    ROUTE_MISSING,
    ROUTE_NEWER,
    ROUTE_NEWER_FAILED,
    ROUTE_NOT_DRAWN,
    ROUTE_UNDRAWN,
    ROUTE_UNREADABLE,
    ROUTES_REGION,
} from './RouteSourcePage';
import {MAX_STOPS} from './types';
import {FOCUS_THROTTLE_MS, POLL_INTERVAL_MS} from './use_route_version';

import {expect, test} from '../../playwright/ct-coverage';
import {serveMapAssets} from '../decorators/location/map/asset_fixtures';
import {OVERLAY_UNREADABLE} from '../page/OverlayPageView';

const SOURCE = '/plugins/com.example.routes/route?card=7';

const AIRFIELDS: Record<string, string> = {
    KGRK: '31.0672,-97.8289',
    ETAR: '49.4369,7.6003',
    KBAD: 'garbage',
};

const FAILING_AIRFIELD = 'KFAI';

async function serveAirfields(page: Page): Promise<void> {
    await page.route('**/api/v1/airport?*', (route) => {
        const ident = new URL(route.request().url()).searchParams.get('v') ?? '';
        if (ident === FAILING_AIRFIELD) {
            return route.fulfill({status: 500, body: ''});
        }
        const value = AIRFIELDS[ident];
        const body = value ? {
            found: true,
            ident,
            iata: '',
            airport: {name: ident, type: '', place: '', elevation: '', iata: '', military: '', runways: [], frequencies: []},
            coordinate: {format: 'dd', value, region: ''},
        } : {found: false, ident, iata: ''};
        return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
    });
}

interface Reply {
    status?: number;
    body: unknown;
}

async function serveRoute(page: Page, reply: () => Reply): Promise<{requests: string[]}> {
    const seen = {requests: [] as string[]};
    await page.route('**/plugins/com.example.routes/**', (route) => {
        seen.requests.push(route.request().url());
        const {status = 200, body} = reply();
        return route.fulfill({status, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body)});
    });
    return seen;
}

async function readTheMap(component: Locator) {
    await expect(component.getByRole('button', {name: 'Reset view'})).toBeVisible({timeout: 15_000});
    await component.getByRole('button', {name: 'read the map'}).dispatchEvent('click');
}

async function settle(page: Page): Promise<void> {
    for (let turn = 0; turn < 5; turn++) {
        await page.evaluate(() => new Promise<void>((resolve) => { // eslint-disable-line no-await-in-loop
            const channel = new MessageChannel();
            channel.port1.onmessage = () => resolve();
            channel.port2.postMessage(0);
        }));
    }
}

async function returnToTheTab(page: Page): Promise<void> {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

async function hideTheTab(page: Page, hidden: boolean): Promise<void> {
    await page.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => state});
        document.dispatchEvent(new Event('visibilitychange'));
    }, hidden ? 'hidden' : 'visible');
}

test.describe('a route source map', () => {
    test('draws two routes, each labeled with its stops in order', async ({mount, page}) => {
        await serveMapAssets(page);
        await serveRoute(page, () => ({body: TWO_ROUTES}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);

        await readTheMap(component);
        await expect(component.getByTestId('drawn-geometry')).toHaveText('LineString:1|LineString:1');

        const entries = component.getByTestId('route-legend-entry');
        await expect(entries).toHaveCount(2);
        await expect(entries.nth(0).getByRole('heading')).toHaveText('A011');
        await expect(entries.nth(0).locator('li')).toHaveText(['FT HOOD', 'HICKAM']);
        await expect(entries.nth(1).getByRole('heading')).toHaveText('B022');
        await expect(entries.nth(1).locator('li')).toHaveText(['GUAM', 'KADENA', 'OSAN']);
        await expect(component.getByRole('heading', {name: 'Two routes'})).toBeVisible();
        await expect(component.getByRole('region', {name: ROUTES_REGION})).toHaveAttribute('tabindex', '0');
        await expect(component).not.toContainText(OVERLAY_UNREADABLE);
    });

    test('lists unresolved ends with their reasons and draws what was placed', async ({mount, page}) => {
        await serveMapAssets(page);
        await serveRoute(page, () => ({body: UNRESOLVED_ENDS}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);

        await readTheMap(component);
        await expect(component.getByTestId('drawn-geometry')).toHaveText('LineString:1');
        await expect(component.getByTestId('route-unplaced').locator('li')).toHaveText([
            'ORIGIN CAMP: no such place',
            'DEST CAMP: ambiguous',
        ]);
    });

    test('places airfields from the plugin\'s own data and says why one could not be', async ({mount, page}) => {
        await serveMapAssets(page);
        await serveAirfields(page);
        await serveRoute(page, () => ({body: {
            version: '1',
            routes: [{label: 'A011',
stops: [
                ...ISSUE_EXAMPLE.routes[0].stops,
                {label: 'BAD FIELD', airport: 'KBAD'},
                {label: 'DOWN FIELD', airport: FAILING_AIRFIELD},
            ]}],
        }}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);

        await readTheMap(component);
        await expect(component.getByTestId('drawn-geometry')).toHaveText('LineString:1');
        await expect(component.getByTestId('route-unplaced').locator('li')).toHaveText([
            `DHAHRAN IN: ${NOT_AN_AIRFIELD}`,
            'CAMP ARIF: ambiguous',
            `BAD FIELD: ${NOT_AN_AIRFIELD}`,
            `DOWN FIELD: ${AIRFIELD_LOOKUP_FAILED}`,
        ]);
    });

    test('a route that cannot be drawn is listed and the page says so', async ({mount, page}) => {
        await serveRoute(page, () => ({body: {version: '1', routes: [{label: 'LONE', stops: [{label: 'a', lat: 0, lon: 0}]}]}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);

        await expect(component.getByTestId('route-message')).toHaveText(ROUTE_UNDRAWN);
        await expect(component.getByTestId('route-legend-entry')).toContainText(`LONE (${ROUTE_NOT_DRAWN})`);
    });

    test('a 404 reads like every other map that is not there, and is announced', async ({mount, page}) => {
        await serveRoute(page, () => ({status: 404, body: {}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);

        await expect(component.getByTestId('route-message')).toHaveText(ROUTE_MISSING);
        await expect(component.getByTestId('route-message')).toHaveAttribute('role', 'status');
    });

    test('a malformed body, or one over a cap, draws nothing', async ({mount, page}) => {
        const overCap = {version: '1', routes: [{label: 'R', stops: Array.from({length: MAX_STOPS + 1}, (_, i) => ({label: `S${i}`, lat: 0, lon: i}))}]};
        let body: unknown = 'not json';
        await serveRoute(page, () => ({body}));

        const malformed = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(malformed.getByTestId('route-message')).toHaveText(ROUTE_UNREADABLE);
        await malformed.unmount();

        body = overCap;
        const tooLong = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(tooLong.getByTestId('route-message')).toHaveText(ROUTE_UNREADABLE);
        await expect(tooLong.getByTestId('route-legend')).toHaveCount(0);
    });

    test('a server error says the route could not be loaded', async ({mount, page}) => {
        await serveRoute(page, () => ({status: 500, body: {}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);

        await expect(component.getByTestId('route-message')).toHaveText(ROUTE_FAILED);
    });

    test('a blob carrying a source the page refuses is never fetched', async ({mount, page}) => {
        const seen = await serveRoute(page, () => ({body: TWO_ROUTES}));

        const component = await mount(<RouteSourceHarness source='/plugins/com.example.routes/../x'/>);

        await expect(component).toContainText(OVERLAY_UNREADABLE);
        expect(seen.requests).toHaveLength(0);
    });
});

test.describe('a route source map that is kept open', () => {
    test.beforeEach(async ({page}) => {
        await page.clock.install();
    });

    test('an unchanged version says nothing on focus, and a changed one offers a reload', async ({mount, page}) => {
        let version = '1';
        const seen = await serveRoute(page, () => ({body: {...TWO_ROUTES, version}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);

        await page.clock.runFor(FOCUS_THROTTLE_MS + 1);
        await returnToTheTab(page);
        await expect.poll(() => seen.requests.length).toBe(2);
        await settle(page);
        await expect(component.getByTestId('route-newer')).toHaveCount(0);

        version = '2';
        await page.clock.runFor(FOCUS_THROTTLE_MS + 1);
        await returnToTheTab(page);
        await expect(component.getByTestId('route-newer')).toHaveText(ROUTE_NEWER);
        await expect(component.getByRole('status').filter({hasText: ROUTE_NEWER})).toHaveCount(1);
    });

    test('focus within the throttle does not fetch, and focus after it does', async ({mount, page}) => {
        const seen = await serveRoute(page, () => ({body: TWO_ROUTES}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);
        await settle(page);

        await returnToTheTab(page);
        await settle(page);
        expect(seen.requests).toHaveLength(1);

        await page.clock.runFor(FOCUS_THROTTLE_MS + 1);
        await returnToTheTab(page);
        await expect.poll(() => seen.requests.length).toBe(2);
    });

    test('the interval notices a newer version without a focus, but not while the tab is hidden', async ({mount, page}) => {
        let version = '1';
        const seen = await serveRoute(page, () => ({body: {...TWO_ROUTES, version}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);
        await settle(page);

        await hideTheTab(page, true);
        version = '2';
        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await settle(page);
        expect(seen.requests).toHaveLength(1);

        await hideTheTab(page, false);
        await expect(component.getByTestId('route-newer')).toHaveText(ROUTE_NEWER);
        expect(seen.requests).toHaveLength(2);

        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await expect.poll(() => seen.requests.length).toBe(3);
    });

    test('a poll that fails says nothing, and a source that is gone says so', async ({mount, page}) => {
        let reply: Reply = {body: TWO_ROUTES};
        const seen = await serveRoute(page, () => reply);

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);

        reply = {status: 500, body: {}};
        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await expect.poll(() => seen.requests.length).toBe(2);
        await settle(page);
        await expect(component.getByTestId('route-notice')).toHaveText('');

        reply = {status: 404, body: {}};
        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await expect(component.getByTestId('route-notice')).toHaveText(ROUTE_GONE);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);
    });

    test('Reload draws the newer route and moves focus to the routes', async ({mount, page}) => {
        let version = '1';
        await serveRoute(page, () => ({body: version === '1' ? {...TWO_ROUTES, version} : {...UNRESOLVED_ENDS, version}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);

        version = '2';
        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await component.getByRole('button', {name: 'Reload'}).click();

        await expect(component.getByTestId('route-legend-entry')).toHaveCount(1);
        await expect(component.getByTestId('route-legend-entry')).toContainText('C033');
        await expect(component.getByTestId('route-newer')).toHaveCount(0);
        await expect(component.getByRole('region', {name: ROUTES_REGION})).toBeFocused();
    });

    test('a Reload that fails keeps the route already drawn and says so', async ({mount, page}) => {
        let reply: Reply = {body: {...TWO_ROUTES, version: '1'}};
        await serveRoute(page, () => reply);

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);

        reply = {body: {...TWO_ROUTES, version: '2'}};
        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await expect(component.getByTestId('route-newer')).toHaveText(ROUTE_NEWER);

        reply = {status: 500, body: {}};
        await component.getByRole('button', {name: 'Reload'}).click();

        await expect(component.getByTestId('route-notice')).toContainText(ROUTE_NEWER_FAILED);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);
        await expect(component.getByRole('button', {name: 'Reload'})).toBeEnabled();
    });

    test('a Reload that finds the version already shown clears the notice', async ({mount, page}) => {
        let version = '1';
        await serveRoute(page, () => ({body: {...TWO_ROUTES, version}}));

        const component = await mount(<RouteSourceHarness source={SOURCE}/>);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);

        version = '2';
        await page.clock.runFor(POLL_INTERVAL_MS + 1);
        await expect(component.getByTestId('route-newer')).toHaveText(ROUTE_NEWER);

        version = '1';
        await component.getByRole('button', {name: 'Reload'}).click();

        await expect(component.getByTestId('route-newer')).toHaveCount(0);
        await expect(component.getByTestId('route-legend-entry')).toHaveCount(2);
    });
});
