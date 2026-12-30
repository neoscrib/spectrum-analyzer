package main

import (
	"context"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func configuredServer() (*http.Server, error) {
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = "127.0.0.1:8081"
	}
	client := &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	var files fs.FS
	if directory := os.Getenv("STATIC_DIR"); directory != "" {
		files = os.DirFS(directory)
	}
	handler, err := webHandler(newHandler(os.Getenv("RR_APP_KEY"), client), files)
	if err != nil {
		return nil, err
	}
	return &http.Server{
		Addr:              address,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      25 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 * 1024,
	}, nil
}

func main() {
	server, err := configuredServer()
	if err != nil {
		slog.Error("Cannot configure Spectrum server", "error", err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	stopped := make(chan struct{})
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
		close(stopped)
	}()
	slog.Info("Spectrum server listening", "address", server.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		slog.Error("Cannot serve Spectrum", "error", err)
		os.Exit(1)
	}
	<-stopped
}
