package main

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func frontendFixture() fs.FS {
	files := fstest.MapFS{
		"index.html":               {Data: []byte("<!doctype html><title>Spectrum</title>")},
		"assets/app-abcd1234.js":   {Data: []byte("export const spectrum = true;")},
		"assets/dsp-abcd1234.wasm": {Data: []byte{0, 97, 115, 109, 1, 0, 0, 0}},
		"assets/app-abcd1234.css":  {Data: []byte("body{margin:0}")},
		"manifest.webmanifest":     {Data: []byte(`{"name":"Spectrum"}`)},
		"sw.js":                    {Data: []byte("self.addEventListener('install',()=>{});")},
		"audio-worklet.js":         {Data: []byte("// audio worklet")},
		".env":                     {Data: []byte("never expose")},
	}
	for _, f := range files {
		f.ModTime = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	}
	return files
}

func TestFrontendRoutesAndCaching(t *testing.T) {
	handler, err := webHandler(newHandler("", &http.Client{}), frontendFixture())
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		path, contentType, cache string
		status                   int
	}{
		{"/", "text/html", "no-cache", 200},
		{"/index.html", "text/html", "no-cache", 200},
		{"/inspect/channel", "text/html", "no-cache", 200},
		{"/assets/app-abcd1234.js", "text/javascript", "public, max-age=31536000, immutable", 200},
		{"/assets/dsp-abcd1234.wasm", "application/wasm", "public, max-age=31536000, immutable", 200},
		{"/assets/app-abcd1234.css", "text/css", "public, max-age=31536000, immutable", 200},
		{"/manifest.webmanifest", "application/manifest+json", "no-cache", 200},
		{"/sw.js", "text/javascript", "no-cache", 200},
		{"/audio-worklet.js", "text/javascript", "no-cache", 200},
		{"/healthz", "text/plain", "no-store", 200},
		{"/api/armer/aliases", "application/json", "no-store", 200},
		{"/api/tle?id=0", "text/plain", "no-store", 400},
		{"/api/unknown", "text/plain", "no-store", 404},
		{"/api", "text/plain", "no-store", 404},
		{"/assets/missing.js", "text/plain", "no-store", 404},
		{"/assets/missing", "text/plain", "no-store", 404},
		{"/missing.wasm", "text/plain", "no-store", 404},
		{"/icons/missing", "text/plain", "no-store", 404},
		{"/licenses/missing", "text/plain", "no-store", 404},
		{"/.env", "text/plain", "no-store", 404},
		{"/assets/../index.html", "text/plain", "no-store", 404},
		{"/assets", "text/plain", "no-store", 404},
	} {
		t.Run(tc.path, func(t *testing.T) {
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest("GET", tc.path, nil))
			if w.Code != tc.status || !strings.HasPrefix(w.Header().Get("Content-Type"), tc.contentType) || w.Header().Get("Cache-Control") != tc.cache {
				t.Fatalf("status=%d content-type=%q cache=%q body=%q", w.Code, w.Header().Get("Content-Type"), w.Header().Get("Cache-Control"), w.Body.String())
			}
			if w.Header().Get("Cross-Origin-Opener-Policy") != "same-origin" || w.Header().Get("Cross-Origin-Embedder-Policy") != "credentialless" {
				t.Fatal(w.Header())
			}
			if w.Header().Get("Permissions-Policy") != "usb=(self)" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatal(w.Header())
			}
			if tc.path == "/sw.js" && w.Header().Get("Service-Worker-Allowed") != "/" {
				t.Fatal(w.Header())
			}
		})
	}
}

func TestFrontendHeadRangeAndRevalidation(t *testing.T) {
	h, _ := webHandler(newHandler("", &http.Client{}), frontendFixture())
	for _, path := range []string{"/", "/assets/app-abcd1234.js", "/healthz"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("HEAD", path, nil))
		if w.Code != 200 || w.Body.Len() != 0 {
			t.Fatalf("HEAD %s: %d %s", path, w.Code, w.Body.String())
		}
	}
	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/assets/dsp-abcd1234.wasm", nil)
	r.Header.Set("Range", "bytes=0-3")
	h.ServeHTTP(w, r)
	if w.Code != 206 || w.Body.String() != string([]byte{0, 97, 115, 109}) {
		t.Fatalf("range: %d %q", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r = httptest.NewRequest("GET", "/", nil)
	r.Header.Set("If-Modified-Since", time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).Format(http.TimeFormat))
	h.ServeHTTP(w, r)
	if w.Code != 304 || w.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("revalidation: %d %s", w.Code, w.Body.String())
	}
}

func TestFrontendMethodsAndAPIIsolation(t *testing.T) {
	h, _ := webHandler(newHandler("", &http.Client{}), frontendFixture())
	for _, path := range []string{"/", "/healthz", "/assets/app-abcd1234.js"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("POST", path, nil))
		if w.Code != 405 || w.Header().Get("Allow") != "GET, HEAD" {
			t.Fatalf("POST %s: %d", path, w.Code)
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, post(`{"username":"test","password":"test"}`))
	if w.Code != 503 || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("API POST: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/unknown", nil)
	r.Header.Set("Accept", "application/json")
	h.ServeHTTP(w, r)
	if w.Code != 404 || strings.Contains(w.Body.String(), "Spectrum") {
		t.Fatal("JSON request got SPA fallback")
	}
}

func TestFrontendMustExistAndAPIDevelopmentMode(t *testing.T) {
	if _, err := webHandler(http.NotFoundHandler(), fstest.MapFS{}); err == nil {
		t.Fatal("missing build accepted")
	}
	h, err := webHandler(newHandler("", &http.Client{}), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/healthz", "/api/armer/aliases"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 {
			t.Fatal(path, w.Code)
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 404 {
		t.Fatal(w.Code)
	}
}
