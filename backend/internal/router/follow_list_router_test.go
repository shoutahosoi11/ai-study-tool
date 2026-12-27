package router

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	firebaseauth "firebase.google.com/go/v4/auth"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
	"github.com/shout/ai-study-tool/backend/internal/di"
	"github.com/shout/ai-study-tool/backend/internal/domain"
	appmiddleware "github.com/shout/ai-study-tool/backend/internal/middleware"
)

type routerSessionVerifier struct{}

func (routerSessionVerifier) VerifySessionCookieAndCheckRevoked(ctx context.Context, sessionCookie string) (*domain.AuthToken, error) {
	return nil, errors.New("not implemented")
}

type routerTokenVerifier struct{}

func (routerTokenVerifier) VerifyIDTokenAndCheckRevoked(ctx context.Context, idToken string) (*firebaseauth.Token, error) {
	return nil, errors.New("not implemented")
}

// routerExtensionTokens accepts every extension token with the scopes that a new extension gets.
type routerExtensionTokens struct{}

func (routerExtensionTokens) FindActiveByTokenHash(ctx context.Context, tokenHash string, now time.Time) (*domain.ExtensionToken, error) {
	return &domain.ExtensionToken{
		ID:          uuid.New(),
		UserID:      uuid.New(),
		FirebaseUID: "firebase-uid-1",
		Scopes:      domain.DefaultExtensionTokenScopes(),
	}, nil
}

func TestFollowListRoutesRequireUserRead(t *testing.T) {
	sessionAuth, err := appmiddleware.NewSessionAuthMiddleware(routerSessionVerifier{}, "development")
	if err != nil {
		t.Fatalf("session auth: %v", err)
	}
	bearerAuth, err := appmiddleware.NewFirebaseMiddleware(routerTokenVerifier{})
	if err != nil {
		t.Fatalf("bearer auth: %v", err)
	}
	extensionAuth, err := appmiddleware.NewExtensionAuthMiddleware(routerExtensionTokens{})
	if err != nil {
		t.Fatalf("extension auth: %v", err)
	}
	hybridAuth, err := appmiddleware.NewHybridAuthMiddleware(
		sessionAuth, bearerAuth, extensionAuth, appmiddleware.NewCSRFMiddleware("development"), "development",
	)
	if err != nil {
		t.Fatalf("hybrid auth: %v", err)
	}
	e := echo.New()
	registerUserRoutes(e.Group("/api/v1"), &di.Container{}, hybridAuth.Authenticate, passThroughMiddleware)

	cases := []struct {
		name          string
		authorization string
		want          int
	}{
		{name: "without signing in", want: http.StatusUnauthorized},
		{name: "with an extension token that has only highlight scopes", authorization: "Bearer " + domain.ExtensionTokenPrefix + "test", want: http.StatusForbidden},
	}
	for _, tc := range cases {
		for _, kind := range []string{"following", "followers"} {
			t.Run(tc.name+"/"+kind, func(t *testing.T) {
				req := httptest.NewRequest(http.MethodGet, "/api/v1/users/"+uuid.NewString()+"/"+kind, nil)
				if tc.authorization != "" {
					req.Header.Set("Authorization", tc.authorization)
				}
				rec := httptest.NewRecorder()

				e.ServeHTTP(rec, req)

				if rec.Code != tc.want {
					t.Fatalf("status = %d, want %d", rec.Code, tc.want)
				}
			})
		}
	}
}
