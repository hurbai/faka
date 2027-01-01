package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"faka/internal/config"
	"faka/internal/events"
	"faka/internal/handler"
	"faka/internal/repository"
	"faka/internal/security"
	"faka/internal/service"
	"faka/web"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("load config: %v", err)
	}

	cipher, err := security.NewCipher(cfg.CardKey, cfg.IsProduction())
	if err != nil {
		log.Fatalf("init encryption cipher: %v", err)
	}

	db, err := repository.OpenDB(cfg.DBPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer db.Close()

	repo := repository.New(db)
	if cfg.SeedDemo {
		if err := repo.Seed(context.Background(), cipher); err != nil {
			log.Fatalf("seed database: %v", err)
		}
	} else {
		if err := repo.SeedBase(context.Background()); err != nil {
			log.Fatalf("init database: %v", err)
		}
	}

	notifier := events.NewLogNotifier()
	paymentSvc := service.NewPaymentService(repo, cipher, cfg)
	orderSvc := service.NewOrderService(repo, cipher, cfg, paymentSvc, notifier)
	adminSvc := service.NewAdminService(repo, cipher)

	pubHandler := handler.NewPublicHandler(cfg, repo, orderSvc, paymentSvc)
	admHandler := handler.NewAdminHandler(cfg, repo, adminSvc, orderSvc, paymentSvc)
	router := handler.NewRouter(cfg, pubHandler, admHandler, web.DistFS())

	// Periodic background expiration of stale pending orders & 10s crypto payment reconciliation
	stopBg := make(chan struct{})
	go func() {
		expireTicker := time.NewTicker(1 * time.Minute)
		cryptoTicker := time.NewTicker(10 * time.Second)
		defer expireTicker.Stop()
		defer cryptoTicker.Stop()
		for {
			select {
			case <-expireTicker.C:
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				_, _ = repo.ExpireStaleOrders(ctx)
				cancel()
			case <-cryptoTicker.C:
				ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
				orderSvc.PollPendingCryptoOrders(ctx)
				cancel()
			case <-stopBg:
				return
			}
		}
	}()

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("Faka server listening on %s (env=%s, mock_pay=%v)", cfg.Addr, cfg.Env, cfg.EnableMockPay)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen and serve: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	close(stopBg)

	log.Println("Shutting down Faka server...")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("server forced shutdown: %v", err)
	}
	log.Println("Faka server stopped.")
}
