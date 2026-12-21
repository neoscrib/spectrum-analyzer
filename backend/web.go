package main

import (
	"bytes"
	"fmt"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// The Vite build is copied into the image, so the standard library file server
// is sufficient: no reverse proxy, framework, or second process is needed.
// A nil filesystem retains API-only mode for local Vite development.
func webHandler(api http.Handler, files fs.FS) (http.Handler, error) {
	var index []byte
	var indexInfo fs.FileInfo
	var static http.Handler
	if files != nil {
		var err error
		index, err = fs.ReadFile(files, "index.html")
		if err != nil {
			return nil, fmt.Errorf("read frontend index: %w", err)
		}
		indexInfo, err = fs.Stat(files, "index.html")
		if err != nil || indexInfo.IsDir() {
			return nil, fmt.Errorf("frontend index is not a regular file")
		}
		static = http.FileServerFS(files)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Permissions-Policy", "usb=(self)")
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Header().Set("Cross-Origin-Embedder-Policy", "credentialless")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
			api.ServeHTTP(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Use GET or HEAD.", http.StatusMethodNotAllowed)
			return
		}
		if r.URL.Path == "/healthz" {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			if r.Method == http.MethodHead {
				w.Header().Set("Content-Length", "3")
				return
			}
			_, _ = w.Write([]byte("ok\n"))
			return
		}
		if static == nil {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" || name == "index.html" {
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			http.ServeContent(w, r, "index.html", indexInfo.ModTime(), bytes.NewReader(index))
			return
		}
		if !fs.ValidPath(name) || hiddenPath(name) {
			http.NotFound(w, r)
			return
		}
		info, err := fs.Stat(files, name)
		if err != nil {
			// Never return HTML for missing modules, WASM, icons or API calls.
			accept := r.Header.Get("Accept")
			if path.Ext(name) != "" || strings.HasPrefix(name, "assets/") || strings.HasPrefix(name, "icons/") || strings.HasPrefix(name, "licenses/") || (accept != "" && accept != "*/*" && !strings.Contains(accept, "text/html")) {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			http.ServeContent(w, r, "index.html", indexInfo.ModTime(), bytes.NewReader(index))
			return
		}
		if info.IsDir() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if strings.HasPrefix(name, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		switch path.Ext(name) {
		case ".wasm":
			w.Header().Set("Content-Type", "application/wasm")
		case ".webmanifest":
			w.Header().Set("Content-Type", "application/manifest+json")
		case ".js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".css":
			w.Header().Set("Content-Type", "text/css; charset=utf-8")
		}
		if name == "sw.js" {
			w.Header().Set("Service-Worker-Allowed", "/")
		}
		static.ServeHTTP(w, r)
	}), nil
}

func hiddenPath(name string) bool {
	for _, segment := range strings.Split(name, "/") {
		if strings.HasPrefix(segment, ".") {
			return true
		}
	}
	return false
}
