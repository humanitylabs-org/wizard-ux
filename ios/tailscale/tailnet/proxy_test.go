package tailnet

import (
	"context"
	"encoding/base64"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"tailscale.com/ipn"
)

func TestProxyRefuses(t *testing.T) {
	n := New(Config{Dir: t.TempDir(), Key: make([]byte, 32)})
	n.SetBox("Box.example.ts.net.")
	p := &Proxy{Password: "pw", Allow: n.Allowed, Dial: func(context.Context, string, string) (net.Conn, error) {
		t.Fatal("must not dial")
		return nil, nil
	}}
	for name, tc := range map[string]struct {
		auth, host string
		want       int
	}{
		"no password":    {"", "box.example.ts.net:443", http.StatusProxyAuthRequired},
		"wrong password": {"app:nope", "box.example.ts.net:443", http.StatusProxyAuthRequired},
		"other host":     {"app:pw", "example.com:443", http.StatusForbidden},
		"look-alike":     {"app:pw", "box.example.ts.net.evil.com:443", http.StatusForbidden},
	} {
		r := httptest.NewRequest(http.MethodConnect, "http://"+tc.host, nil)
		r.Host = tc.host
		if tc.auth != "" {
			r.Header.Set("Proxy-Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(tc.auth)))
		}
		w := httptest.NewRecorder()
		p.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%s: got %d, want %d", name, w.Code, tc.want)
		}
	}
	if !n.Allowed("box.example.ts.net:8796") {
		t.Error("the Wizard must be allowed on any port")
	}
}

func TestRelayOnlyThisWizard(t *testing.T) {
	n := New(Config{Dir: t.TempDir(), Key: make([]byte, 32)})
	n.SetBox("box.example.ts.net")
	for _, bad := range []string{"http://box.example.ts.net/a.mp3", "https://example.com/a.mp3", "file:///etc/passwd"} {
		if _, err := n.MediaURL(bad, ""); err == nil {
			t.Errorf("accepted %s", bad)
		}
	}
}

func TestStoreIsSealed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state")
	key := make([]byte, 32)
	s, err := openStore(path, key)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.WriteState(ipn.StateKey("k"), []byte("secret-value")); err != nil {
		t.Fatal(err)
	}
	again, _ := openStore(path, key)
	if v, err := again.ReadState("k"); err != nil || string(v) != "secret-value" {
		t.Fatalf("round trip: %q %v", v, err)
	}
	key[0] = 1
	other, err := openStore(path, key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := other.ReadState("k"); err != ipn.ErrStateNotExist {
		t.Fatalf("another key must start empty, got %v", err)
	}
}
