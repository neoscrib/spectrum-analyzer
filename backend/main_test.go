package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestServerConfiguration(t *testing.T) {
	t.Setenv("LISTEN_ADDR", "")
	t.Setenv("STATIC_DIR", "")
	t.Setenv("RR_APP_KEY", "")
	local, err := configuredServer()
	if err != nil {
		t.Fatal(err)
	}
	if local.Addr != "127.0.0.1:8081" || local.ReadHeaderTimeout <= 0 || local.MaxHeaderBytes <= 0 {
		t.Fatalf("unexpected development defaults for %s", local.Addr)
	}
	dir := t.TempDir()
	t.Setenv("STATIC_DIR", dir)
	t.Setenv("LISTEN_ADDR", ":8080")
	if _, err = configuredServer(); err == nil {
		t.Fatal("expected an error when the configured directory has no index")
	}
	if err = os.WriteFile(filepath.Join(dir, "index.html"), []byte("Analyzer"), 0600); err != nil {
		t.Fatal(err)
	}
	server, err := configuredServer()
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	server.Handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))
	if server.Addr != ":8080" || w.Code != http.StatusOK || w.Body.String() != "Analyzer" {
		t.Fatalf("unexpected frontend response on %s: %d %q", server.Addr, w.Code, w.Body.String())
	}
}
