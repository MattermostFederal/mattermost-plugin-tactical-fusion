# Route-source map mode (`/map?source=`)

Issue: #120, feat: route-source map mode for drawing routes served by another plugin.

## Context

The TPFDD coordination plugin (`com.mattermost.tpfdd-coord`) holds deployment
rows whose routes run Origin, POE, an optional intermediate stop, POD and
Destination. TPFDD resolves place names itself but has no map. It wants to link
a row, or a whole card, to a Tactical Fusion map that draws the route.

`/map` can draw a coordinate, an airfield (`?airport=`) or a stamped post
(`?post=`). It cannot draw data that lives in another plugin. Two constraints
decide the design:

- **The data is per-user.** `/bridge/v1` may never carry per-user data, so the
  server cannot fetch on a reader's behalf. The page's own script fetches with
  the reader's session, and Tactical Fusion's server never sees the body.
- **The data changes.** An open map has to notice a newer `version` and offer a
  reload.

The intended outcome is a generic mode. Tactical Fusion learns nothing about
TPFDD beyond the response contract and an admin allowlist of plugin ids.

## Decisions taken

- **Allowlist:** a new text setting, `LocationMapRouteSourcePlugins`, holding
  comma-separated plugin ids. It is empty by default, so the mode stays off
  until an admin names a plugin.
- **Capability:** `/bridge/v1/info` reports `route-source` only when the caller
  can use it. That means the map page is on (`locationMaps().Page`) and the
  caller's `Mattermost-Plugin-ID` is on the allowlist. The answer depends only
  on the request and the admin settings, so the bridge invariant holds.
- **Stop labels:** the map draws unlabelled reticle markers, as the airfield
  route overlay does today, because the map has no text layer. Each route's
  name and its numbered stops appear in a legend in the page's bottom bar, in
  that route's color. Drawing text on the map would need a symbol layer and
  glyphs, and is left for later.
- **Legs:** legs are straight segments, as in `routeLegs`. A run of legs breaks
  at a stop that could not be placed, so the map never draws a leg the data
  does not contain.
- **Reload:** the reload button fetches and redraws in place, without reloading
  the whole page.

## Server

### 1. Configuration (`server/configuration.go`, `plugin.json`)

- Add `LocationMapRouteSourcePlugins string` to the config struct.
- Add `func (c *configuration) routeSourcePlugins() []string`:
  - Split the value on commas and whitespace, then trim each entry.
  - Keep only ids that pass `model.IsValidPluginId`, and drop
    `manifest.Id`, because Tactical Fusion is never its own source.
  - Remove duplicates.
- Add a `"type": "text"` entry in `plugin.json`, in the location map section
  after `EnableLocationMapPage` (`plugin.json:165`). Copy the
  `LocationMapPackagesDir` entry (`plugin.json:172`) for its shape. The help
  text must not contain a backtick.

### 2. Source validation and the page (`server/maproute.go`)

Follow the shape of `server/mapairport.go`.

- Add `const sourceParam = "source"` beside `postParam` and `airportParam`.
- `routeSource(raw string, allowed []string) (string, bool)` is a pure function
  with a table test. It rejects:
  - a value over `maxRouteSourceBytes` (2048)
  - a control character, a backslash or a `#`
  - a value that does not start with `/plugins/`, or that starts with `//`
  - a value where `url.Parse` gives a scheme, host, user or opaque part
  - a raw-path segment that is empty, or whose `url.PathUnescape` is `.` or
    `..` or contains `/` or `\`. This also catches `%2e%2e` and `%2f`, which
    browsers would otherwise normalize.
  - a plugin id (the segment after `plugins`) that is not exactly an allowed id
  - a path with nothing after `/plugins/<id>/`

  When it accepts, it returns the re-serialized `path[?rawQuery]`. A query
  string is allowed because a caller will need a card id.
- `serveRouteSourceMapPage(w, r, source)`:
  - On refusal, answer
    `decorators.WriteError(w, 400, errcode.WithCode(errcode.HTTPMapRouteSourceRefused, "That is not a route source this map may draw."))`.
    Nothing is fetched, because the page is never rendered.
  - Otherwise call `location.RenderOverlayPage(w, r.URL.Query(), p.packageNames(), routeSourceKind, blob)`,
    with `blob = {"source": "<validated>"}` and
    `const routeSourceKind = "route-source"`.
  - Leave Cache-Control at the shell's default, `no-store`.
- `server/http.go:110-134`: dispatch `source=` after `post=` and `airport=`.
  This keeps the order of precedence and the disabled check that runs first, so
  a disabled page answers `HTTPMapDisabled` exactly as the other modes do.
- The page CSP needs no change. `PageMapping` already sets `connect-src 'self'`,
  which allows the same-origin fetch and nothing else.

### 3. Bridge capability (`server/bridge.go`, `bridgeclient/types.go`)

- Add `Capabilities []string \`json:"capabilities"\`` to
  `bridgeclient.InfoResponse`, with a doc comment. It is always written, `[]`
  when empty, the same as `Types`.
- Add `const CapabilityRouteSource = "route-source"` in `bridgeclient`, with a
  doc comment.
- In `bridgeInfo()` (`bridge.go:294`), take the request's plugin id from
  `serveBridgeInfo`. Append the capability when `p.locationMaps().Page` is true
  and the caller is in `routeSourcePlugins()`.
- This is an additive v1 change, so `APIVersion` stays 1.

### 4. Error code

- Add `HTTPMapRouteSourceRefused` = `12012`, the next free code in the
  `http.go` range.
- Make the four edits together: the constant, the `AllCodes` entry, the call
  site, and a row in `public/help/error-codes.html` next to the `TF-12009` row.

## Webapp

New directory `webapp/src/routesource/`, laid out like `src/geojson/` and
`src/avreport/`.

### 5. Reader (`routesource/types.ts`)

Validation is all or nothing, in the style of `geojson/types.ts:199-262`. It
uses `record()` and `Object.hasOwn`, and rejects at a cap rather than slicing.

- `readRouteDocument(body: unknown): RouteDocument | null`.
- `version` is a non-empty string of at most 64 characters. `title` is optional,
  at most 128.
- `routes` is a non-empty array of at most `MAX_ROUTES = 16` routes. Each route
  has a `label` of at most 64 characters and a `stops` array of 1 to
  `MAX_STOPS = 16` stops.
- Each stop has a `label` of at most 64 characters and **exactly one** of:
  - `lat` and `lon`: finite numbers, latitude in [-90, 90] and longitude in
    [-180, 180]
  - `airport`: matches `IDENT` (`decorators/airport/airport.ts:9`)
  - `unresolved`: a string of at most 128 characters
- Lengths are measured in code points. Unknown keys are ignored, so the
  contract can grow.
- The client also rejects a body over `MAX_BODY_BYTES = 256 KiB` before
  `JSON.parse`.

### 6. Fetch (`routesource/client.ts`)

- `fetchRouteSource(source, signal)` returns one of `{status: 'ready', doc}`,
  `{status: 'missing'}` (404), `{status: 'unreadable'}`, or
  `{status: 'failed'}`.
  - `unreadable` covers a validation failure, a body that is not JSON, or one
    over the cap.
  - `failed` covers a network error, a timeout or another status.
- The request uses `credentials: 'same-origin'`, `cache: 'no-store'`,
  `redirect: 'error'`, the `X-Requested-With: XMLHttpRequest` header and an
  AbortController timeout, as in `decorators/cached_client.ts:42-64`.
- The URL is the site basename (`page/basename.ts`) followed by the source.
- The page checks the source a second time, independently of the server. It
  must start with `/plugins/`, contain no `//`, no backslash and no dot
  segment, and survive `new URL(source, location.origin)` with the same origin.
  This matches the repo's two-gates habit.

### 7. Placing stops (`routesource/place.ts`)

- An `airport` stop is resolved through the existing cached airfield client
  (`request` in `decorators/airport/airport.ts:168`, which calls
  `/api/v1/airport`). Each ident is fetched once.
- An ident that is not in the airfield data becomes unplaced, with the reason
  "Not in this plugin's airfield data". A failed lookup becomes unplaced with
  "The airfield could not be looked up".
- The result is `PlacedRoute{label, color, stops: {label, at: LatLon | null, reason?}[]}`.
- Extract the run-building loop from `routeLegs`
  (`decorators/airport/route.ts:116-138`) into a shared
  `legsThrough(points: (LatLon|null)[], color): MapShape[]`. The airfield route
  then calls it as well, so both overlays break a run the same way.
- A route with fewer than two placed stops is listed in the legend but not
  drawn.
- Colors come from a fixed palette. It starts with `ROUTE_COLOR` (`#b8770f`),
  and its hex values are checked through `styleOf` by a spec.

### 8. Page (`routesource/RouteSourcePage.tsx`, `routesource/RouteSourceMap.tsx`)

- `OverlayPageView.drawingFor()` (`page/OverlayPageView.tsx:71`) gains a
  `ROUTE_SOURCE_KIND` case. It reads `{source}` from the blob and mounts
  `RouteSourcePage`.
- `RouteSourceMap` copies `AirfieldsMapCanvas` (`airport/AirfieldsMap.tsx:21-49`):
  `lat`/`lon` are `null`, with `markers`, `geometries`, the `extentLabel` text
  ("N routes, M stops placed"), `fill` and `openAt={openingCamera()}`.
- The page has these states, in the existing `styles.empty` and bar layout:
  - loading
  - 404: "There is no map here."
  - unreadable: "This route could not be shown."
  - failed: "The route could not be loaded."
  - ready: the map, plus a bar showing the title and a legend. The legend shows
    each route's color swatch and label and its numbered stops. A side note
    lists each unplaced stop with its reason, under its route.
- Polling (`use_route_version.ts`):
  - Refetch on `visibilitychange` to visible and on `focus`, at most once every
    10 s.
  - Also refetch every `POLL_INTERVAL_MS = 60_000` while the page is visible.
  - Compare only `version`. When it differs, show "This route has a newer
    version." with a **Reload** button.
  - A failed poll is ignored.
  - Reload runs a full fetch and redraw.
  - Cleanup goes through the effect's disposer.

## Documentation and repository text

- `public/help/integration.html`:
  - Add a "Route source maps" section, anchored `id="route-source"`. It covers
    the URL form, the allowlist, that the reader's session is used, the
    response contract with its caps, the polling behavior, and the capability.
  - Add `capabilities` to the `/info` row (around line 453).
- `public/help/admin.html`: add a row for the new setting, anchored
  `id="location-map-route-source-plugins"`, next to
  `#enable-location-map-page`.
- `CLAUDE.md`:
  - Add `maproute.go` to the server table and `src/routesource/` to the webapp
    table.
  - Add one invariant: a route source is fetched by the reader's browser and
    never by the server, and the server refuses a source before rendering a
    page that could fetch it.
  - Add a sync-table row for the kind constant.
- Reply to the owners' question on the issue, after confirming the wording
  against `buildLink`:
  - The stable way to center on a coordinate is to ask the bridge for it, with
    `POST /bridge/v1/link` and type `location`, rather than hand-building
    `f`/`v`.
  - `/map` accepts only a canonical token in a known format that round-trips
    (`location.go:518-548`). A hand-built `v` with extra precision or trailing
    zeroes is refused with `LocationPageParamsInvalid`.

## Tests

**Go**
- `maproute_test.go`: a table for `routeSource` covering:
  - accepted cases: a plain path, a path with a query, a nested path
  - refused cases: a scheme, `//host`, `/plugins/x/../y`, `%2e%2e`, `%2F`, a
    backslash, a fragment, a control character, an id not on the list,
    Tactical Fusion's own id, a bare `/plugins/<id>`, a value over the length
    cap, and an empty allowlist
- Route tests through `ServeHTTP`:
  - an allowed source renders the overlay root with `data-overlay-kind="route-source"`
    and the escaped blob
  - a refused source gives 400 and `TF-12012`
  - with the page switch off, the answer is `HTTPMapDisabled`
  - `post=` together with `source=` takes the post path
  - no session redirects to login
- `routeSourcePlugins` parsing: commas, spaces, invalid ids, duplicates and
  the plugin's own id.
- Bridge `info`:
  - the capability is present only when the page is on and the caller is
    allowed
  - `capabilities` is `[]` otherwise
  - the bridgeclient round trip still works
- Sync test `TestWebappRouteSourceKindMatches` holds `routeSourceKind` and
  `ROUTE_SOURCE_KIND` together, following `TestWebappAirportMapKindMatches`.

**Webapp**
- `routesource/types.spec.ts`:
  - the issue's example document
  - each cap at its limit and one over
  - a stop with two location forms or with none
  - non-finite and out-of-range coordinates
  - a lower-case ident
  - `__proto__` keys
  - a non-string version
- `routesource/client.spec.ts`: status mapping, an oversized body, a body that
  is not JSON, and the second gate on the source.
- `routesource/place.spec.ts`:
  - a run breaks at an unplaced stop
  - a route with fewer than two placed stops is not drawn
  - an unknown airfield becomes unplaced with its reason
- The existing `airport/route.spec.ts` passes unchanged after `legsThrough` is
  extracted.
- `routesource/RouteSourcePage.pw.tsx` uses `page.route` mocks and
  `OverlayPageHarness`. It covers each acceptance example in #120:
  - two routes drawn and listed in the legend
  - unresolved Origin and Destination listed with their reasons
  - a 404 shows "There is no map here."
  - a malformed body, or one over a cap, draws nothing
  - a version change on focus shows the notice, and Reload draws the new route
- `page/PageEntry.pw.tsx`: add a planted root with the route-source kind.

## Verification

1. `make check-style && make test`. Coverage must stay above the 90/80 gates
   (`make coverage`).
2. `make docker-setup && make deploy`, then in System Console set
   `LocationMapRouteSourcePlugins` to a test plugin id. Use a tiny local plugin,
   or temporarily allow a second deployed plugin with a static JSON route.
3. Open the following `/map` URLs:
   - `/plugins/com.mattermost.plugin-tactical-fusion/map?source=%2Fplugins%2F<id>%2Froute.json`:
     check the routes, the legend and the unplaced list.
   - The same URL with `..`, a host, or an id that is not allowed: expect 400
     `TF-12012`, with no request in the network tab.
   - With the page switch turned off: expect 404 `TF-12004`.
   - After changing the served `version` and refocusing the tab: expect the
     reload notice, and Reload redraws.
4. `curl -H 'Mattermost-Plugin-ID: <id>'` through a plugin, or call the
   `bridgeclient` `Info` test, to confirm the `capabilities` list.
