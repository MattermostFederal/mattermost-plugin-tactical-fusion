# Tactical Fusion Plugin Guidelines

## Overview

Mattermost Tactical Fusion enriches conversations with mission-relevant context:
geospatial data, CoT, time zones, IP intelligence, CVEs, and other operational
information. The server is Go, the webapp TypeScript/React.

Shipped today: the decorator framework and seven decorators, DTG, Location,
Airfields, Aviation reports, Frequencies, Notes and Cyber context, plus the bundled
offline map, the Cursor on Target renderer and the GeoJSON renderer. The rest is
not implemented.

A decorator finds a token in a posted message, rewrites it in
`MessageWillBePosted` into a markdown link whose query string carries the
already-parsed data, and renders the detail behind it in a hover card, the
right-hand sidebar, and a standalone server-rendered page.

## Architecture

### `server/`

| Path | What lives there |
|---|---|
| `main.go` | `plugin.ClientMain`, blank-imports `time/tzdata` so zones work in minimal images |
| `plugin.go` | The `Plugin` struct, `OnActivate`, `OnPluginClusterEvent` |
| `configuration.go` | Config struct and `OnConfigurationChange`, plus `dtgFormats`/`locationFormats`/`locationMaps` |
| `hooks.go` | `MessageWillBePosted`, `decoratePost`, `stampStandalonePost`, the post size constants |
| `hooks_stamp.go` | The forged-type strip, `runStamper`, the props ladder, the attachment ownership check |
| `hooks_cot.go`, `hooks_geojson.go` | The Cursor on Target and GeoJSON stampers: the fence and attachment sources, the refusal notices |
| `hooks_avreport.go` | The aviation report stamper: the fence and bare sources, the attachment gate, the two rungs |
| `http.go` | `ServeHTTP`: its recover, `/decorate/<type>`, `/map`, `/packages/<name>`, `/api/v1/*`, `/bridge/v1/*`, `/mcp`, and the session gate |
| `api.go` | Authenticated JSON API: `/preferences`, `/convert`, `/features`, `/airport`, `/avreport`, `/packages`, `/decorate`, `/link` |
| `api_cyber.go`, `api_cyber_datasets.go` | `/api/v1/cyber`, and the system-admin-only `/api/v1/cyber/datasets` behind the System Console's loaded-datasets view |
| `mappost.go` | `/map?post=<id>`: the overlay map page for a stamped post, found through `stampedTypes` |
| `mapairport.go` | `/map?airport=<ident>`: the airfield map page, rendered through the overlay shell |
| `maproute.go` | `/map?source=<path>`: the route source map page, its source check against `LocationMapRouteSourcePlugins`, rendered through the overlay shell |
| `packages.go` | Detail map packages: discovery in the package directory, header validation, install and remove |
| `bridge.go` | The plugin bridge: `/bridge/v1/{decorate,link,info,airport}` for other plugins, and the `decorate`/`link` operations `/api/v1` shares |
| `mcp.go`, `mcp_tools.go`, `mcp_decode_tools.go`, `mcp_create_tools.go`, `mcp_cyber_tool.go` | The Agents MCP server: the `/mcp` endpoint, its lifecycle, the link and lookup tools, the tools that decode reports, CoT, GeoJSON, frequencies and date-time groups, the two that build CoT and GeoJSON, and the batch cyber indicator lookup |
| `preferences.go`, `preferences_cache.go` | Per-reader KV store and its cluster-aware cache |
| `command*.go` | The `/tactical-fusion` slash command and its example builders |
| `errcode/` | The `TF-NNNN` catalog |
| `decorators/` | Framework: registry, tagger, boundary guard, shared page shell |
| `decorators/dtg/` | Date-time groups and RFC 3339 timestamps |
| `decorators/location/` | Coordinate grammars, geodesy, MGRS, rendering, conversion; `mapdata/` holds the generated country polygons |
| `decorators/airport/` | ICAO and IATA airfields, their runways and frequencies; `data/` holds the three embedded CSVs and their provenance |
| `decorators/frequency/` | Radio frequencies behind `FREQ:`: the grammar, the band and allocation tables, the page |
| `decorators/note/` | Notes: a link whose `v` is markdown, built by `/tactical-fusion note` or the bridge and never matched in message text; the page shows the source |
| `avreport/` | Aviation reports: the METAR, TAF and NOTAM decoders, the decorator, the table, the page, the props; `data/` holds the contraction and Q-code tables |
| `cot/` | Cursor on Target: the bounded XML parse, the type tables, the post props |
| `decorators/cyber/` | Security indicators: the five grammars, the embedded ATT&CK and CWE catalogs, the enrichment renderer; `intel/` reads the datasets on disk and unpacks a `.tsv.gz` beside itself |
| `cyberdata.go` | Cyber dataset discovery, the reopen-on-change cache, the `TF-210NN` codes |
| `geojson/` | GeoJSON: the bounded JSON walk, the parts/rings shape, the post props |

### `webapp/`

| Path | What lives there |
|---|---|
| `src/index.tsx` | `initialize()`, registration, the disposer list run by `uninitialize()` |
| `src/decorators/` | Framework: registry, click handler, styles, selection store, theme, `Tooltip` |
| `src/decorators/{dtg,location,airport,frequency,note,cyber}/` | Panels, hovers, and per-decorator clients; `frequency/bands.ts` is the band table the Go side is held to; `note/NoteMarkdown.tsx` renders through Mattermost's `window.PostUtils` and falls back to the source |
| `src/cot/` | The Cursor on Target post body, its card and its map |
| `src/geojson/` | The GeoJSON post body, its card, its map, its panel and its reader |
| `src/routesource/` | The route source page: the document reader and its caps, the same-origin fetch, stop placement, the map, the legend and the version poll |
| `src/avreport/` | The aviation report reader, client, card, post body, panel, hover and map; `src/decorators/avreport/` is the link's decorator entry |
| `src/decorators/location/map/` | `LocationMap` (presentation) and `use_map_instance.ts` (the MapLibre lifecycle); `paint.ts` (the simplestyle gate), `overlay.ts` (what is drawn), `bounds.ts` (framing), `label.ts` (the accessible text); MapLibre loading, the basemap reader, span arithmetic |
| `src/page/` | Standalone pages' entry point, built by a second webpack config into `public/app/page.js` |
| `src/components/rhs/` | `RhsView` and `RhsTitle` |
| `src/panels.ts` | The table of what the right-hand sidebar can show, decorators and the non-decorator cards alike |
| `src/preferences/`, `src/features/`, `src/packages/` | Module-state caches in front of `/preferences`, `/features` and `/packages` |
| `src/admin/` | The System Console custom settings: the detail map package uploader and the loaded cyber datasets |
| `src/bridge/` | `window.TacticalFusion` for other plugins' webapps: `decorate`, `link`, the `Link` component, the ready event |

### Elsewhere

- `plugin.json` generates `server/manifest.go` and `webapp/src/manifest.ts` at build time (both gitignored).
- `build/mapdata/` (stdlib-only, `make map-data`) generates the country polygons; `build/maptiles/` (containerised, `make map-tiles`) generates the PMTiles basemap and glyph ranges. Both outputs are committed.
- `build/airportdata/` (stdlib-only, `make airport-data`) filters the upstream airfield CSV and merges `supplement/airports.csv`, the committed airfields that are not upstream (today eleven fictional `(DEMO-DATA)` fields). Not in the test path.
- `build/devagent/` (stdlib-only, `make docker-agent`) configures the Docker stack's Agents plugin through its own API: the OpenAI service, the settings, and the `@fusion` agent. Idempotent; development only.
- `bridgeclient/` is the importable Go client other plugins call the bridge through. It is a published package, so its exported symbols carry doc comments for pkg.go.dev; that is the only code here that does.
- `public/help/` is the built-in documentation, served by Mattermost with no route in the server code.
- `docker-compose.dev.yml` and `docker/` back `make deploy`.
- `implementation-plans/` holds the plans features were built from.

## Invariants

The short list of things that break something real if you get them wrong.

**Decoration rewrites the stored message.** It is permanent, it lands in
exports, and it survives uninstall. Nothing on that path may ever stop somebody
from posting: a panic is recovered, an over-long result is skipped, and the
recover logs through an API handle captured before the deferred call.

**An edit keeps its text and loses nothing the plugin wrote.**
`MessageWillBeUpdated` never rewrites or re-decorates the message. It puts back
the old post's plugin-owned type and every `tactical_fusion*` props key, because
core keeps `Post.Type` on a `PATCH`, replaces the props, and sets `edit_at` only
when the message changes: without it a props-only edit forges a card that every
`edit_at` check reads as genuine. Tests assert both halves.

**`findProtectedRanges` is the entire safety story.** Anything it fails to
recognize is a corruption bug. Widen it only with a regression test per
construct, and never let overlapping spans be discarded rather than merged.

**Boundary guards live in `Pattern.Boundary`, never in the regex.** A pattern
that consumes its own guard breaks the next match on the same line. Use the
shared `decorators.BoundaryOK`/`BadNeighbor`; do not hand-write a third copy.

**Separators are `[ \t]*`, never `\s*`.** RE2's `\s` includes `\n`, so a label
ending a line would claim the start of the next one.

**A link may never disagree with itself.** The URL carries the identity only
(`f`/`v` for location, `v` for airfields, the canonical token for DTG), and
every route re-derives the rest and requires it to round-trip. Nothing derived
travels in the URL. An "Open larger" link also carries the reader's camera as a
`#map=<zoom>/<lat>/<lon>` fragment, which no route ever receives: it decides
where the page opens, never what it says.

**Render to the resolution the token carried, and round rather than truncate.**
Padding a field the author never wrote is a claim. Grid cells and area cells are
the exception: a cell is chosen by containment, so those encoders truncate.

**A zero value means "use the default", everywhere** in reader preferences. That
is what makes "Restore defaults" a delete. Preference row ids reach the KV store:
add and retire freely, rename never.

**A PUT replaces the whole preferences blob.** Always go through
`savePreferencesSection`/`resetPreferencesSection`, which re-read first.

**Format switches govern decoration only; map switches are read at render.**
A link already written keeps working after its format is switched off, which is
why decorators stay registered with everything off. Maps are the deliberate
exception and the `Formats` doc comment names it.

**`Page.Capability` decides the whole CSP.** `PageStatic` is what a page should
want; `PageMapping` gives back a per-response `'nonce-...' 'strict-dynamic'`
script source for the bundle, `worker-src`, `img-src data:` and `connect-src
'self'`. Never `script-src 'self'`: it would let any same-origin URL that
answers with script, including another plugin's, run on a route that echoes
author text. `ScriptSrc` must be relative.

**A map that cannot become ready must say so.** MapLibre tiles in a worker, so a
worker that never arrives leaves `load` unfired and raises no error: the note sat
on "Loading map…" forever. Readiness is bounded by `READY_DEADLINE_MS`, the same
medicine `loadMapLibre` and `basemap.ts` already apply to their own fetches.

**MapLibre's worker and its shared chunk ship together in a content-keyed
directory.** The worker imports the shared chunk by a fixed relative name, and
`/static/plugins/**` is served with a one year max-age, so a fixed name is a
chunk that outlives the worker it belongs to. `make bundle` fails on a pair that
is missing, split, or not in a `maplibre-<hash>/` directory.

**The basemap's cache buster is the archive's digest, never the plugin version.**
The bundle is re-extracted on every install, so `Last-Modified` moves while the
bytes do not, and a browser revalidating a cached byte range then gets the whole
43 MB archive instead of a 206.

**Setting `Post.Type` costs the post its Elasticsearch/OpenSearch matches**,
its auto-translation, its embeds and its slack-style message attachments. Its
FILE attachments survive: they are drawn outside `PostBodyAdditionalContent`.
This line said "file attachment list" and a card grew a download link on the
strength of it. The inline map, the airfield route map,
the Cursor on Target card, the GeoJSON card and the aviation report card are
the only five things that do it; `EnableLocationMapInline`, `EnableAirportRoute`,
`EnableCot`, `EnableGeoJSON` and `EnableAvReportCard` are how an install opts
out of each.

**A stamped post is never decorated, and the stamp is atomic.** Three formats
stamp: Cursor on Target, then GeoJSON, then aviation reports. All three run
through `runStamper`, which declares the recover as its first statement and
spans the strip, the source-finding, any filestore call, the parse and the
commit, because `decoratePost` calls them from outside `decorateMessage`'s
recover and there is no other one on that path.

CoT is tried first and wins, because the card renders the text around an event
as plain text and a decorator link written into that text could not render
there. The same is true of the GeoJSON card. The type and
the props are committed together on a clone, after the whole props map has been
measured against `PostPropsMaxUserRunes`: a half-stamp costs the post its search
matches forever, and props sized off the event alone can have the server refuse
the post outright.

**A style an author wrote passes two gates before it is paint.** Go validates a
color to a hex triple and a width, opacity or marker size to its own range;
`styleOf` validates every one of them again in the webapp, and a shape that
fails carries nothing so the theme decides. The second gate is load-bearing:
`Number('')` is 0 and `Number('1e999')` is `Infinity`. Widths are refused, never
clamped, because a clamp draws what the document did not ask for while claiming
to honor it. The map's style tests read the FEATURE property, never the layer's
paint: the paint is a data-driven expression and reads the same whatever the
author supplied. `marker-symbol` is listed and not drawn, because there is no
sprite to point it at.

**The unlabeled GeoJSON spellings ship off.** A `json` fence, a `.json` file and
a bare object are read only with `EnableGeoJSONUnlabeled`, because stamping is
permanent and ordinary JSON is pasted into chat constantly.

**A map shape carries its rings, and a point is a marker.** `geometry-fill` and
`geometry-outline` render no point, and a single-ring polygon paints a hole as a
solid island. `MapShape` carries its own color, so `paintGeometry` is a
`coalesce` over the feature property rather than a scalar, and `styleOf` is the
gate the scalar used to be.

**Longitudes are unwrapped across the whole overlay, never per shape.** Two
shapes either side of the antimeridian each unwrap to themselves and union to a
359 degree box, which slips under `spansTheWorld`'s 360 test and frames the
planet backwards.

**Recognition is narrow where a false positive is permanent.** GeoJSON reads a
fence labeled `geojson` and a `.geojson` file, never `json` or `.json`: a wrongly
stamped post loses its search matches and its embeds forever, with no way for
the author to undo it, and ordinary JSON is pasted into chat constantly. Two tests assert the ambiguous spellings are ignored, so widening
this has to change a test rather than slip through.

**The strip clears every `custom_tf_` type and every `tactical_fusion*` props
key on every post**, the same prefixes the edit path restores. The commit copies
existing props forward, so a forged sibling blob would otherwise reach stored
props permanently, and a table of today's types would let a post forged now for
a type a later release adds render as genuine once it ships. Decoration writes
`custom_tf_location` and `custom_tf_airfields` back after the strip.
`stampedTypes` is only how `/map?post=` finds a blob.

**A bare report is only the report.** A report posted without a fence is read
only when the text carries no letter that is not upper case, so caseless
scripts such as Arabic and CJK stay prose too, and, over several lines, no markdown
metacharacter; otherwise the author's own words would be folded into a "Not
decoded" cell or a card forever. A fence is the author saying what it holds.

**`/bridge/v1` is gated only on `Mattermost-Plugin-ID`, so it may never answer
with per-user or per-channel data.** A plugin request carries no reader. Every
bridge answer is a pure function of the request and the admin switches; a route
that needs a reader belongs somewhere a user id is proven. `sessionUserID` returns
no reader for any request carrying that header, so a plugin request reaching
`/api/v1` or a page route is treated as signed out. Within `v1` changes are
additive only, because the callers are other teams' plugins.

**`/mcp` is the one transport that may read a reader, and only through
`pluginmcp.GetUserID`.** Agents propagates the acting user, and the helper
stashes it in the request context under an unexported key after its plugin-id
check. A tool that wants a reader goes through that function and refuses when it
returns empty; reading `X-Mattermost-UserID` from the headers is a disclosure
bug, because the header is trustworthy only inside a request that arrived
through `pluginmcp.Server.ServeHTTP`. No tool shipped today reads one, and a
test calls every registered tool with no user id to keep that deliberate. The
route sits above the method check and the session gate: MCP is POST, and a
plugin request has no session to redirect.

**A route source is fetched by the reader's browser, never by the server.**
`/map?source=` names a path under `/plugins/<id>/` for an id an admin allowed,
and the server refuses any other source before it renders a page that could
fetch it. The page checks the path again, fetches it same-origin with the
reader's session and `redirect: 'error'`, and draws nothing from a body its
reader refuses. The server never sees the body, which is what keeps per-user
route data off `/bridge/v1`.

**`plugin.json` may not contain a backtick.** Both generated manifests embed it
inside a literal a backtick terminates, so one breaks the Go and the webapp build
at once, hundreds of lines from the cause.

**The post size limit cannot be read from the API.** `decoratePost` uses the
floor (`safePostRunes`), and `examples` measures every message against the same
floor before it writes any of them, refusing the whole run rather than posting
some of it.

**A cyber indicator is decorated from the build and enriched from the install.**
`Parse` reads only the embedded ATT&CK and CWE catalogs and `net/netip`, never a
dataset file, so the same message decorates the same way on every node and every
day. Enrichment is read at render, the way `Decorator.Maps` is. A CVE is
recognized by shape rather than by lookup, because identifiers are issued daily
and a lookup would make decoration depend on which node answered. Nothing on the
post path opens a file.

**A missing dataset and a missing row say different things.** "Not in the
vulnerability dataset generated X" and "no vulnerability dataset is installed"
are opposite answers to a responder, and collapsing them would report that
something is not being exploited on the strength of an absent file. The status
sentences are built once in `format.go` so no surface can restate one.

**Every user-facing failure and every `p.API.Log*` call carries a `TF-NNNN`.**
Adding one is four edits that go together: the constant, the `AllCodes` entry,
the call site, and a row in `public/help/error-codes.html`.

**Anchor ids in `public/help/` are a contract**, and those pages must stay
light-only and self-contained so they render air-gapped. The only script they
may load is their own `copy.js`, which enhances and never enables: every page
must still work with scripting off.

### Cross-language sync points

Go and TypeScript hold duplicate copies of a few things, and Go and the map
generator hold one more, each guarded by a test that fails in Go when either
side moves alone. Change both halves together.

| Duplicate | Guard |
|---|---|
| Canonical token shapes, band/column/row classes, area alphabets | `webapp_sync_test.go`, `TestWebappAreaAlphabetsMatch` |
| The `Conversion` payload: names, **types** and order | `webapp_sync_test.go` |
| The row catalog: ids, labels, order | `TestWebappRowCatalogMatches` |
| The format id list | `TestWebappFormatListMatches` |
| The `/features` payload | `TestWebappFeatureShapeMatches` |
| The `/airport` payload, walked through every nested interface | `TestWebappAirportShapeMatches` |
| The ident and IATA shapes, and the airfield map kind | `TestWebappAirportIdentShapeMatches`, `TestWebappAirportMapKindMatches` |
| The route source overlay kind, path prefix, byte cap and segment minimum, and the paths both sides accept and refuse | `TestWebappRouteSourceShapeMatches`, and `route_source_paths.json`, which `maproute_test.go` and `types.spec.ts` both read |
| The 30 minute cache TTL | `TestWebappCacheLifetimeMatches` |
| The `data-maps` attribute and its tokens | `TestWebappMapSurfaceAttributeMatches` |
| The cyber wire shapes: names, types and order | `TestWebappCyber*ShapeMatches` |
| The cyber decorator type | `TestWebappCyberTypeMatches` |
| The cyber kind vocabulary and its order | `TestWebappCyberKindsMatch` |
| Each cyber kind's canonical shape expression | `TestWebappCyberShapeExpressionsMatch` |
| Which reference URLs become links: `isWebURL` and `isWebLink` | `detail_test.go` and `cyber.spec.ts` hold the same table |
| The `cvedetail.tsv`, `cwedetail.tsv`, `attackdetail.tsv`, `advisory.tsv`, `netlists.tsv`, `hashlists.tsv`, `capec.tsv` and `cveattack.tsv` row shapes, between `build/cyberdata` and `intel` | The same-named files in `intel/testdata/`, which the generator must reproduce and the reader must parse |
| The seam zoom: `seamZoom` and `SEAM_ZOOM` in `map/span.ts` | `TestSeamZoomMatchesTheWebapp`, `TestDetailPackagesStartAtTheSeam` |
| The detail layer set: `DETAIL_SOURCE_LAYERS` in `map/maplibre.ts` | `TestArchiveCarriesEveryLayerTheStyleDraws`, and `style.spec.ts` holds the built style to the same list |
| The package name grammar: `packageNamePattern` and `PACKAGE_NAME` | `TestWebappPackageNameGrammarMatches` |
| The same grammar again, as the `case` in the Makefile's bundle guard | `TestBundleGuardAcceptsExactlyWhatDiscoveryDoes`, which compares behavior rather than text and holds the guard to `LC_ALL=C` |
| The `data-packages` attribute and its separator | `TestWebappPackagesAttributeMatches` |
| The CoT post type, props key and props version | `TestWebappCotPostTypeMatches` |
| The GeoJSON post type, props key, props version and source kinds | `TestWebappGeoJSONPostTypeMatches` |
| The aviation report post type, props key, version, source kinds, caps and decorator type | `TestWebappAvReportPostTypeMatches` |
| The aviation report kinds and their order | `TestWebappAvReportKindsMatch` |
| The aviation report props shape, walked rather than scraped | `TestWebappAvReportShapeMatches` |
| The frequency token shape, range and the band and allocation tables | `TestWebappFrequencyTokenShapeMatches`, `TestWebappFrequencyBandsMatch` |
| The note type, its param and `MaxNoteRunes`/`MAX_NOTE_RUNES` | `TestWebappNoteShapeMatches` |
| The GeoJSON `kind` vocabulary and its order | `TestWebappGeoJSONKindsMatch` |
| The GeoJSON panel's hideable sections: ids, labels, order | `TestWebappGeoJSONSectionCatalogMatches` |
| The GeoJSON props shape, walked rather than scraped | `TestWebappGeoJSONShapeMatches` |
| The GeoJSON reader truncating nothing | `TestWebappGeoJSONTruncatesNothing` |
| The GeoJSON caps a forged blob is refused at, rather than truncated to | `TestWebappGeoJSONCapsMatch` |
| The CoT props shape: every key Go writes and the webapp reads | `TestWebappCotShapeMatches`, on a fixture built from `cot.FixtureDetail()` |
| The `<detail>` extension registry: every key it can write | Same test, plus `TestEveryRegisteredKeyIsWrittenFromTheFixture` |
| The CoT semantic classes | `TestWebappCotClassesMatch` |
| The CoT panel's hideable sections: ids, labels, order | `TestWebappCotSectionCatalogMatches` |
| The caps a forged blob is held to: vertices, checklist kinds, events | `TestWebappBlobCapsMatch` |
| The source kinds a stamped post may name | `TestWebappCotPostTypeMatches` |
| The processing path, which is an array rather than a rendered string | `TestWebappReadsTheProcessingPath` |
| A checklist, counted by element name rather than decoded | `TestWebappReadsTheChecklist` |
| The package list's 60 second lifetime | `TestWebappPackageCacheLifetimeMatches` |
| The map schema: `mapSchemaVersion` and `schemaPrefix`, and `MAP_SCHEMA` and `SCHEMA_PREFIX` in `build/maposm/build.sh` | `TestMapSchemaMatchesTheGenerator` |
| Rendering fixtures | `format_test.go` and `format.spec.ts` hold the same table |
| Zone ordering and its tiebreak | Both sides assert the same London/Reykjavik pair |
| The bridge wire types: `bridgeclient` structs and `webapp/src/bridge/types.ts`, names, types, optionality and order | `TestWebappBridgeShapeMatches` |
| The bridge decline reasons | `TestWebappBridgeDeclineReasonsMatch` |
| `bridgeclient.PluginID` and its type constants | `TestBridgeClientPluginIDMatchesManifest`, `TestBridgeClientTypesAreTheRegisteredDecorators` |

The token grammar itself is Go-only, so the two sides cannot drift on it.

## Coding conventions

- **Do not comment the code.** No prose comments in new or modified code, and
  delete the ones in code you touch. This overrides "match the surrounding
  style", because much of this repository predates the rule. Keep directives
  (`//go:embed`, `//go:generate`, `//nolint:...`, `//go:build`, `// #nosec`,
  `// eslint-disable-*`, `// @ts-expect-error`) and generated-file and license
  headers.
- **Do not strip comments from code you are not otherwise touching.**
- Carry the meaning in the code: name things so the intent reads, give a magic
  number a named constant, extract a named function rather than heading a block
  with a comment, and put invariants in test names
  (`TestRoundToNormalizesNegativeZero`, `TestGEOREFIsLongitudeFirst`).
- Never use em dashes anywhere, including commit messages. A test enforces it.
- Keep the plugin minimal. Avoid abstractions the code that exists today does
  not need.
- Server: follow Mattermost plugin API conventions, and log through
  `p.API.LogError`/`LogWarn`/`LogInfo`.
- Webapp: functional React components with hooks.
- Tests that want "every row", "every format" or "every code" must read the
  catalog rather than list it.

## Build and test

- `make dist` builds the bundle. `make check-style` lints both halves.
- `make test` runs the tests and depends on `map-data-check`, which fails on a
  basemap that is not what the committed source produces. That ordering is
  load-bearing: the webapp's digest check is skipped on plain-HTTP origins, so
  drift would otherwise surface only on an HTTPS install as every panel
  reporting that the map could not be loaded.
- `make map-data` / `make map-data-check` regenerate the country polygons and
  fail on stale artifacts. `make map-tiles` and `make airport-data` are one-off
  generators in the test path of nothing.
- `make coverage` merges backend and frontend summaries. It passes
  `-coverpkg=./server/...` (without it the shared page shell reads as 0%) and
  `-short`, which skips the generated corpus sweeps in `location`. Anything else
  slow enough to need that should get `testing.Short()` rather than a bigger
  timeout. The sweeps run in full under `make test`, which is what CI gates on.
- Local stack: `make docker-setup` (Mattermost plus PostgreSQL on `:8065`,
  `admin`/`password`), `make deploy` to install into it (it also configures an `@fusion` Agents bot on `gpt-5.5` with structured output, channel mention tool calling and the Mattermost MCP server over HTTP on, and every Tactical Fusion tool on auto run everywhere, when `OPENAI_API_KEY` is set; `make docker-agent` alone reruns that), `make deploy-local` for
  your own server, `make docker-logs`/`docker-reset`/`docker-stop`/`docker-down`,
  and `make nuke` to tear everything down.

## Commits and releases

Releases are automated with **release-please** driven by
[Conventional Commits](https://www.conventionalcommits.org/).

- Write conventional subjects, on commits and on PR titles, since PRs
  squash-merge. `feat:` bumps minor, `fix:`/`perf:`/`deps:` patch, `feat!:` or a
  `BREAKING CHANGE:` footer bumps minor while pre-1.0
  (`bump-minor-pre-major`). `chore:`/`docs:`/`test:`/`refactor:`/`style:`/
  `build:`/`ci:` do neither and stay out of the changelog. A `Release-As:`
  footer sets the version directly.
- **Do not hand-edit `plugin.json`'s `version` or `CHANGELOG.md`.**
  release-please owns them through its Release PR.
- release-please opens its "chore(main): release X.Y.Z" PR as a draft. A
  release ships when the maintainer marks it ready and merges it.
- Only `release.yml`'s `publish` job holds the signing key. It runs in the
  `release` environment and runs no repository code; the build job, which runs
  the whole toolchain, never sees the key. Keep `PLUGIN_SIGNING_KEY` and its
  passphrase as secrets of that environment, never of the repository or the
  organization, where any branch's workflow could read them. A release refuses
  a tag whose commit is not on `main`.
- Every tool the release runs is pinned: `GRYPE_VERSION`,
  `GOVULNCHECK_VERSION`, `cyclonedx-npm` as an exact dev dependency, and the CodeQL bundle by `CODEQL_SHA256_linux64` and
  `CODEQL_SHA256_osx64`. Bump a pin deliberately, never to `latest`.
- `make release` refreshes the cyber data before it builds: `cyber-refresh`
  fetches every source and rebuilds the embedded catalogs and `assets/cyber` in
  the working tree, so the shipped data is newer than the tagged commit's, except
  `advisory.tsv`: `www.cisa.gov` answers 403 to the advisory pages from GitHub's
  runners, so that file is rebuilt on a workstation with `make cyber-advisories`
  and ships as committed. `cyber-release-package` packs the full `cve` and
  `cvedetail` datasets
  and DB-IP City Lite into `build/cyberdata/release`, which the workflow
  attaches to the release. `CYBER_REFRESH=0` releases the committed data.
- A release publishes two bundles. The standard one must stay under Mattermost's
  default 100 MiB upload limit (`FileSettings.MaxFileSize`, which gates plugin
  upload), and `bundle-size-check` fails `make dist` and `make release` when it
  does not. `release-full-bundle` builds `<id>-<version>-full.tar.gz`: the same
  bundle with the full `cve`/`cvedetail` in place of the KEV slices and DB-IP
  City Lite added, deliberately over the limit, for air-gapped installs.
- A `maps` job in `release.yml`, which starts once the plugin build succeeds, runs `make
  map-release`: every `release`-profile row of `build/maposm/regions.txt` built
  from one fresh Geofabrik cut (`latest-cut.sh` picks the newest date every
  extract shares), each held under the 512 MiB package upload limit, attached
  with `PACKAGES.sha256` and `MAP-SOURCES.lock`. Only a major version bump
  rebuilds them that way: a minor or patch release runs `make map-carry` instead,
  copying and re-verifying the previous release's set, unless
  `build/maposm/previous-release.sh` finds the map recipe or toolchain pins
  changed since that release or a package missing from it. The bundled Hawaii
  and Guam archives are never rebuilt by a release.

## CI and security

Workflows: `pr.yml` (style/test/build), `security.yml` (SBOM plus Grype plus
CodeQL into Code Scanning, and govulncheck), `release-please.yml`,
`release.yml`, `preview.yml`. Everything is reproducible locally, so verify with `make
check-style && make test`, `make sbom-audit`, `make govulncheck`, `make
codeql-analyze && make security-gate`, and `make release` for the full tagged
pipeline.

The `preview` label on a PR runs `preview.yml`, which stands up a throwaway
Mattermost server with the `plugin-dist` artifact `pr.yml` built and posts the
URL on the PR. The workflow never runs PR code on its runner, though the
preview server does run the PR's plugin build, and it is a verbatim copy of
`templates/preview.yml` in the private `MattermostFederal/pr-preview` repo, whose
README documents the hook contract. What a preview does beyond installing the
bundle lives in `.preview/deploy.sh`, the part of `make deploy` a preview can do:
it fetches the latest release's map packages and cyber datasets into the
server's data directory, verified against `PACKAGES.sha256` and
`DATASETS.sha256` and kept across redeploys, and points `LocationMapPackagesDir`
and `CyberDatasetsDir` at them. The `@fusion` agent is left out because it needs
an OpenAI key. The hook is read from the base branch, so a change to it reaches
previews only after it merges. Keep it in step with `make deploy`.

Suppress a false-positive CVE in `.grype.yaml` with a documented reason, never
blanket-ignore, and note that suppression is not available for anything that
ships and runs in the reader's browser (MapLibre): the process there is upgrade
or pin.

`make virus-scan` (`build/virus-scan.sh`) unpacks each bundle and fails on any
ClamAV finding `build/virus-allowlist.txt` does not name as a (path glob,
signature) pair, and on any scan error. Allow a pair only for a proven false
positive, with the reason and how it was found, and prefer changing the
generated text when the match is in data we build: `attackText` defangs web shell
paths (`IISpool[.]aspx`) because the bundled MITRE ATT&CK text matched
`Win.Downloader.Agent-9865457-0`, so the list has no entries today.

GitHub Actions are pinned to full commit SHAs with a `# vX.Y.Z` comment. Resolve
the tag to its SHA when adding or bumping one, and keep the comment accurate.
Never use floating tags.


## Dependency Licensing

The plugin bundle ships to customers, so **no copyleft dependencies in
anything that ends up in the bundle** (Go modules in `go.mod`, npm packages in
`webapp/package.json`, or vendored code under `public/`).

- Forbidden: GPL (v2/v3), AGPL (v3), SSPL, CC BY-SA, and other strong or
  network copyleft licenses.
- Weak copyleft (LGPL, MPL 2.0, EPL) is off limits by default. Ask before
  adding one.
- Preferred: MIT, BSD-2/3-Clause, Apache 2.0, ISC, Unlicense, CC0.
- Check the license before adding any dependency, including transitive ones.
  Unclear or unstated license means treat it as forbidden and ask.
- `make license-check` enforces this from the SBOMs, and `make sbom-audit`
  runs it alongside the CVE scan. Both run in CI on every PR, so a copyleft
  dependency fails the build rather than being caught by review.
- An unavoidable exception goes in `.licenses.json`, keyed to one component and
  one license, with a reason.
- `make bundle` writes `THIRD-PARTY-NOTICES.txt` into every bundle from the
  dependencies' own license files, and fails on one that ships no license text.
  Adding a dependency that publishes none means recording what it does declare
  under `noticeFallbacks`.
- If a copyleft library seems unavoidable, present alternatives and tradeoffs
  instead of adding it.

Copyleft is fine in tooling that never ships: scripts under `scripts/`, dev
containers, CI workflows, and test-only tooling that stays out of the bundle.
