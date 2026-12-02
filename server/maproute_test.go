package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/mattermost/mattermost/server/public/plugin"

	"github.com/MattermostFederal/mattermost-plugin-tactical-fusion/bridgeclient"
	"github.com/MattermostFederal/mattermost-plugin-tactical-fusion/server/decorators/location"
	"github.com/MattermostFederal/mattermost-plugin-tactical-fusion/server/errcode"
)

const routeSourcePlugin = "com.example.routes"

func routeSourcePluginAllowed(t *testing.T) *Plugin {
	t.Helper()

	p := newTestPlugin(t, "https://example.com", true)
	withConfiguration(p, func(c *configuration) { c.LocationMapRouteSourcePlugins = routeSourcePlugin })
	return p
}

func routeSourceRequest(p *Plugin, query string) *httptest.ResponseRecorder {
	req := withSession(httptest.NewRequest(http.MethodGet, "/map?"+query, nil))
	rec := httptest.NewRecorder()
	p.ServeHTTP(&plugin.Context{}, rec, req)
	return rec
}

type routeSourcePathTable struct {
	Allowed  string `json:"allowed"`
	Accepted []struct {
		Source    string `json:"source"`
		Canonical string `json:"canonical"`
	} `json:"accepted"`
	Refused            []string `json:"refused"`
	RefusedByAllowList []string `json:"refusedByAllowList"`
}

func readRouteSourcePaths(t *testing.T) routeSourcePathTable {
	t.Helper()

	var table routeSourcePathTable
	if err := json.Unmarshal([]byte(readWebappFile(t, "routesource", "route_source_paths.json")), &table); err != nil {
		t.Fatalf("route_source_paths.json does not parse: %v", err)
	}
	return table
}

func TestRouteSourceAcceptsWhatTheWebappTableAccepts(t *testing.T) {
	table := readRouteSourcePaths(t)

	for _, tc := range table.Accepted {
		t.Run(tc.Source, func(t *testing.T) {
			got, ok := routeSource(tc.Source, []string{table.Allowed})
			if !ok || got != tc.Canonical {
				t.Fatalf("routeSource(%q) = %q, %v, want %q", tc.Source, got, ok, tc.Canonical)
			}
		})
	}
}

func TestRouteSourceRefusesWhatTheWebappTableRefuses(t *testing.T) {
	table := readRouteSourcePaths(t)

	for _, raw := range append(table.Refused, table.RefusedByAllowList...) {
		t.Run(raw, func(t *testing.T) {
			if got, ok := routeSource(raw, []string{table.Allowed}); ok {
				t.Fatalf("routeSource(%q) accepted %q", raw, got)
			}
		})
	}
}

func TestRouteSourceRefusesEverythingWithAnEmptyAllowList(t *testing.T) {
	if got, ok := routeSource("/plugins/com.example.routes/route", nil); ok {
		t.Fatalf("accepted %q with no plugin allowed", got)
	}
}

func TestRouteSourceCapsWhatItHandsOnNotOnlyWhatItWasGiven(t *testing.T) {
	allowed := []string{routeSourcePlugin}
	prefix := "/plugins/" + routeSourcePlugin + "/"

	atCap := prefix + strings.Repeat("a", maxRouteSourceBytes-len(prefix))
	if got, ok := routeSource(atCap, allowed); !ok || len(got) != maxRouteSourceBytes {
		t.Fatalf("a source exactly at the cap was refused")
	}
	if _, ok := routeSource(atCap+"a", allowed); ok {
		t.Fatal("a source one byte over the cap was accepted")
	}

	expands := prefix + strings.Repeat(" ", (maxRouteSourceBytes-len(prefix))/2)
	if len(expands) > maxRouteSourceBytes {
		t.Fatal("the fixture is over the cap before escaping")
	}
	if got, ok := routeSource(expands, allowed); ok {
		t.Fatalf("a source that escapes to %d bytes was accepted", len(got))
	}
}

func TestRouteSourcePluginsKeepOnlyOtherPluginsAndReportTheRest(t *testing.T) {
	allowed, ignored := parseRouteSourcePlugins(" com.example.routes,com.example.other\ncom.example.routes  ,, ab, not/a.plugin, " + manifest.Id + "\tcom.mattermost.tpfdd-coord ")

	if want := []string{"com.example.routes", "com.example.other", "com.example.routes", "com.mattermost.tpfdd-coord"}; !reflect.DeepEqual(allowed, want) {
		t.Errorf("allowed = %q, want %q", allowed, want)
	}
	if want := []string{"ab", "not/a.plugin", manifest.Id}; !reflect.DeepEqual(ignored, want) {
		t.Errorf("ignored = %q, want %q", ignored, want)
	}
}

func TestRouteSourcePluginsAreNoneByDefault(t *testing.T) {
	if got := (&configuration{}).routeSourcePlugins(); len(got) != 0 {
		t.Fatalf("routeSourcePlugins() = %q, want none", got)
	}
}

func TestAnIgnoredRouteSourcePluginIsLoggedWithItsCode(t *testing.T) {
	p, api := newActivationPlugin(t)
	api.loadedConfig = `{"LocationMapRouteSourcePlugins": "com.example.routes, ` + manifest.Id + `"}`

	if err := p.OnConfigurationChange(); err != nil {
		t.Fatalf("OnConfigurationChange: %v", err)
	}

	if !slices.Contains(api.warnCodes, errcode.PluginRouteSourcePluginIgnored) {
		t.Fatalf("no warn carried %d; warns were %v", errcode.PluginRouteSourcePluginIgnored, api.warnCodes)
	}
}

func TestAValidRouteSourcePluginListLogsNothing(t *testing.T) {
	p, api := newActivationPlugin(t)
	api.loadedConfig = `{"LocationMapRouteSourcePlugins": "com.example.routes, com.mattermost.tpfdd-coord"}`

	if err := p.OnConfigurationChange(); err != nil {
		t.Fatalf("OnConfigurationChange: %v", err)
	}

	if slices.Contains(api.warnCodes, errcode.PluginRouteSourcePluginIgnored) {
		t.Fatalf("a valid list was reported as ignored: %v", api.warnings)
	}
}

func TestTheRouteSourceMapPageServesAShellCarryingOnlyTheSource(t *testing.T) {
	p := routeSourcePluginAllowed(t)

	rec := routeSourceRequest(p, "source=%2Fplugins%2Fcom.example.routes%2Froute%3Fcard%3D7")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (%s)", rec.Code, rec.Body.String())
	}

	body := rec.Body.String()
	for _, want := range []string{
		`data-mode="overlay"`,
		location.OverlayKindAttr + `="` + routeSourceKind + `"`,
		location.OverlayAttr + `="{&#34;source&#34;:&#34;/plugins/com.example.routes/route?card=7&#34;}"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("the shell does not carry %s", want)
		}
	}
	if csp := rec.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "connect-src 'self'") {
		t.Errorf("Content-Security-Policy = %q, want connect-src 'self'", csp)
	}
	if got := rec.Header().Get("Cache-Control"); !strings.Contains(got, "no-store") {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
}

func TestTheRouteSourceMapPageRefusesBeforeRendering(t *testing.T) {
	p := routeSourcePluginAllowed(t)

	for _, query := range []string{
		"source=https%3A%2F%2Fevil.example%2Fplugins%2Fcom.example.routes%2Froute",
		"source=%2Fplugins%2Fcom.example.other%2Froute",
		"source=%2Fplugins%2Fcom.example.routes%2F..%2Fcom.example.other%2Froute",
		"source=%2Fplugins%2Fcom.example.routes%2Froute%23%3Cscript%3E",
	} {
		t.Run(query, func(t *testing.T) {
			rec := routeSourceRequest(p, query)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", rec.Code)
			}
			assertCode(t, rec.Body.String(), errcode.HTTPMapRouteSourceRefused)
			if strings.Contains(rec.Body.String(), "<script") {
				t.Error("the refusal carries a script")
			}
		})
	}
}

func TestTheRouteSourceMapPageNeverWritesTheSourceAsMarkup(t *testing.T) {
	p := routeSourcePluginAllowed(t)

	rec := routeSourceRequest(p, "source=%2Fplugins%2Fcom.example.routes%2F%22%3E%3Cscript%3E%3Fq%3D%22%3E%3Cscript%3E")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if body := rec.Body.String(); strings.Contains(body, "<script>") {
		t.Fatalf("the source reached the page as markup: %s", body)
	}
}

func TestTheRouteSourceMapPageRefusesWhenNoPluginIsAllowed(t *testing.T) {
	p := newTestPlugin(t, "https://example.com", true)

	rec := routeSourceRequest(p, "source=%2Fplugins%2Fcom.example.routes%2Froute")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	assertCode(t, rec.Body.String(), errcode.HTTPMapRouteSourceRefused)
}

func TestTheRouteSourceMapPageNeverDrawsThisPluginsOwnPaths(t *testing.T) {
	p := newTestPlugin(t, "https://example.com", true)
	withConfiguration(p, func(c *configuration) { c.LocationMapRouteSourcePlugins = manifest.Id })

	rec := routeSourceRequest(p, "source="+url.QueryEscape("/plugins/"+manifest.Id+"/api/v1/features"))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	assertCode(t, rec.Body.String(), errcode.HTTPMapRouteSourceRefused)
}

func TestTheRouteSourceMapPageIsGoneWhenTheMapPageIsOff(t *testing.T) {
	p := routeSourcePluginAllowed(t)
	withConfiguration(p, func(c *configuration) { c.EnableLocationMapPage = false })

	rec := routeSourceRequest(p, "source=%2Fplugins%2Fcom.example.routes%2Froute")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
	assertCode(t, rec.Body.String(), errcode.HTTPMapDisabled)
}

func TestAPostIdWinsOverARouteSource(t *testing.T) {
	p, _ := overlayPlugin(t, geoJSONPost(t))
	withConfiguration(p, func(c *configuration) { c.LocationMapRouteSourcePlugins = routeSourcePlugin })

	rec := routeSourceRequest(p, "source=%2Fplugins%2Fcom.example.routes%2Froute&post="+overlayPost)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), location.OverlayKindAttr+`="custom_tf_geojson"`) {
		t.Error("the post did not win over the route source")
	}
}

func TestTheRouteSourceMapPageRequiresASession(t *testing.T) {
	p := routeSourcePluginAllowed(t)

	req := httptest.NewRequest(http.MethodGet, "/map?source=%2Fplugins%2Fcom.example.routes%2Froute", nil)
	rec := httptest.NewRecorder()
	p.ServeHTTP(&plugin.Context{}, rec, req)

	if rec.Code != http.StatusFound {
		t.Fatalf("status = %d, want a redirect to the login", rec.Code)
	}
}

func TestTheRouteSourceMapPageTreatsAPluginRequestAsSignedOut(t *testing.T) {
	p := routeSourcePluginAllowed(t)

	req := withSession(httptest.NewRequest(http.MethodGet, "/map?source=%2Fplugins%2Fcom.example.routes%2Froute", nil))
	req.Header.Set("Mattermost-Plugin-ID", routeSourcePlugin)
	rec := httptest.NewRecorder()
	p.ServeHTTP(&plugin.Context{}, rec, req)

	if rec.Code != http.StatusFound {
		t.Fatalf("status = %d, want a redirect to the login", rec.Code)
	}
}

func TestBridgeInfoOffersRouteSourceOnlyToAnAllowedCallerWhileThePageIsOn(t *testing.T) {
	for _, tc := range []struct {
		name    string
		allowed string
		page    bool
		want    []string
	}{
		{"allowed with the page on", callerPluginID, true, []string{bridgeclient.CapabilityRouteSource}},
		{"allowed among others", "com.example.other, " + callerPluginID, true, []string{bridgeclient.CapabilityRouteSource}},
		{"allowed with the page off", callerPluginID, false, []string{}},
		{"another plugin allowed", "com.example.other", true, []string{}},
		{"nothing allowed", "", true, []string{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := newTestPlugin(t, "https://example.com", true)
			withConfiguration(p, func(c *configuration) {
				c.LocationMapRouteSourcePlugins = tc.allowed
				c.EnableLocationMapPage = tc.page
			})

			rec := bridgeCall(p, http.MethodGet, bridgeInfoPath, callerPluginID, "")
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d (%s)", rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), `"capabilities":[`) {
				t.Errorf("capabilities is not written as a list: %s", rec.Body.String())
			}
			if got := decodeBridge[bridgeclient.InfoResponse](t, rec).Capabilities; !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("capabilities = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestWebappRouteSourceShapeMatches(t *testing.T) {
	raw := readWebappFile(t, "routesource", "types.ts")

	for _, want := range []string{
		"ROUTE_SOURCE_KIND = '" + routeSourceKind + "'",
		"ROUTE_SOURCE_PREFIX = '" + routeSourcePrefix + "'",
		"MAX_ROUTE_SOURCE_BYTES = " + strconv.Itoa(maxRouteSourceBytes) + ";",
		"MIN_ROUTE_SOURCE_SEGMENTS = " + strconv.Itoa(minRouteSourceSegments) + ";",
	} {
		if !strings.Contains(raw, want) {
			t.Errorf("the webapp does not declare %s", want)
		}
	}
}
