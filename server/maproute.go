package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode"

	"github.com/MattermostFederal/mattermost-plugin-tactical-fusion/server/decorators"
	"github.com/MattermostFederal/mattermost-plugin-tactical-fusion/server/decorators/location"
	"github.com/MattermostFederal/mattermost-plugin-tactical-fusion/server/errcode"
)

const (
	sourceParam            = "source"
	routeSourceKind        = "route-source"
	routeSourcePrefix      = "/plugins/"
	maxRouteSourceBytes    = 2048
	minRouteSourceSegments = 3
	routeSourceRefused     = "That is not a route source this map may draw."
)

func (p *Plugin) serveRouteSourceMapPage(w http.ResponseWriter, r *http.Request, raw string) {
	source, ok := routeSource(raw, p.getConfiguration().routeSourcePlugins())
	if !ok {
		decorators.WriteError(w, http.StatusBadRequest,
			errcode.WithCode(errcode.HTTPMapRouteSourceRefused, routeSourceRefused))
		return
	}

	blob, _ := json.Marshal(map[string]string{"source": source})

	location.RenderOverlayPage(w, r.URL.Query(), p.packageNames(), routeSourceKind, string(blob))
}

func routeSource(raw string, allowed []string) (string, bool) {
	if len(raw) > maxRouteSourceBytes ||
		!strings.HasPrefix(raw, routeSourcePrefix) ||
		strings.ContainsAny(raw, `\#`) ||
		strings.ContainsFunc(raw, unicode.IsControl) {
		return "", false
	}

	parsed, err := url.Parse(raw)
	if err != nil {
		return "", false
	}

	path := parsed.EscapedPath()
	segments := strings.Split(strings.TrimPrefix(path, "/"), "/")
	if len(segments) < minRouteSourceSegments {
		return "", false
	}
	for _, segment := range segments {
		if !plainPathSegment(segment) {
			return "", false
		}
	}

	if !slices.Contains(allowed, segments[1]) {
		return "", false
	}

	source := path
	if parsed.RawQuery != "" {
		source += "?" + parsed.RawQuery
	}
	if len(source) > maxRouteSourceBytes {
		return "", false
	}
	return source, true
}

func plainPathSegment(segment string) bool {
	decoded, err := url.PathUnescape(segment)
	if err != nil {
		return false
	}
	return decoded != "" && decoded != "." && decoded != ".." && !strings.ContainsAny(decoded, `/\`)
}
