package tailnet

// A fake Tailscale (coordination server + relay) and a fake Wizard on it, all on this machine.

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"tailscale.com/net/netns"
	"tailscale.com/tailcfg"
	"tailscale.com/tsnet"
	"tailscale.com/tstest/integration"
	"tailscale.com/tstest/integration/testcontrol"
	"tailscale.com/types/logger"
)

const (
	domain  = "tail-scale.ts.net"
	boxName = "box." + domain
)

type fixture struct {
	control *testcontrol.Server
	url     string
	rootPEM []byte
	box     *tsnet.Server
}

func selfSigned(t *testing.T) (tls.Certificate, []byte) {
	rootKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	root := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "wizard test root"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(48 * time.Hour), IsCA: true,
		KeyUsage: x509.KeyUsageCertSign, BasicConstraintsValid: true}
	rootDER, err := x509.CreateCertificate(rand.Reader, root, root, &rootKey.PublicKey, rootKey)
	if err != nil {
		t.Fatal(err)
	}
	root, _ = x509.ParseCertificate(rootDER)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{CommonName: boxName}, DNSNames: []string{boxName},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(47 * time.Hour),
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, KeyUsage: x509.KeyUsageDigitalSignature}
	der, err := x509.CreateCertificate(rand.Reader, leaf, root, &key.PublicKey, rootKey)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: rootDER})
}

const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>WizardOS</title>
<body style="background:#05030c;color:#eee;font:20px system-ui;padding:80px 20px">
<h2>Fake Wizard (test)</h2><p id="s">checking…</p><script src="core/none.js"></script><script>
window.__wosNativeBack = () => '';
const s = document.getElementById('s');
const go = () => fetch('/wizard/health', {cache:'no-store'}).then(r => s.textContent = 'health ' + r.status + ' at ' + new Date().toISOString().slice(11,19), e => s.textContent = 'failed: ' + e);
go(); addEventListener('wos-native-resume', go);
</script>`

func startFixture(t *testing.T) *fixture {
	netns.SetEnabled(false)
	control := &testcontrol.Server{DERPMap: integration.RunDERPAndSTUN(t, logger.Discard, "127.0.0.1"),
		DNSConfig: &tailcfg.DNSConfig{Proxied: true}, MagicDNSDomain: domain, Logf: logger.Discard}
	control.HTTPTestServer = httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Opening the sign-in page signs in.
		if strings.HasPrefix(r.URL.Path, "/auth/") {
			// The fake copies an expired date onto the new sign-in; Tailscale gives a fresh one.
			for _, node := range control.AllNodes() {
				node.KeyExpiry = time.Time{}
				control.UpdateNode(node)
			}
			control.CompleteAuth(control.HTTPTestServer.URL + r.URL.Path)
			fmt.Fprint(w, "signed in")
			return
		}
		control.ServeHTTP(w, r)
	}))
	control.HTTPTestServer.Start()
	t.Cleanup(control.HTTPTestServer.Close)
	f := &fixture{control: control, url: control.HTTPTestServer.URL}

	dir := t.TempDir()
	box := &tsnet.Server{Dir: dir, Hostname: "box", ControlURL: f.url, Logf: logger.Discard, UserLogf: logger.Discard}
	t.Cleanup(func() { box.Close() })
	f.box = box
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if _, err := box.Up(ctx); err != nil {
		t.Fatal(err)
	}
	ln, err := box.Listen("tcp", ":8796")
	if err != nil {
		t.Fatal(err)
	}
	cert, root := selfSigned(t)
	f.rootPEM = root
	mux := http.NewServeMux()
	mux.HandleFunc("/wizard-os-home/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, page)
	})
	mux.HandleFunc("/wizard/health", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, `{"ok":true}`) })
	mux.HandleFunc("/media/song.mp3", func(w http.ResponseWriter, r *http.Request) {
		if c, err := r.Cookie("session"); err != nil || c.Value != "owner" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "audio/mpeg")
		http.ServeContent(w, r, "song.mp3", time.Time{}, strings.NewReader("0123456789"))
	})
	mux.HandleFunc("/media/away", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://example.com/", http.StatusFound)
	})
	go http.Serve(tls.NewListener(ln, &tls.Config{Certificates: []tls.Certificate{cert}}), mux)
	return f
}

// expire does what Tailscale does when a device's sign-in runs out.
func (f *fixture) expire(hostname string) bool {
	found := false
	for _, node := range f.control.AllNodes() {
		if node.Hostinfo.Hostname() == hostname {
			node.KeyExpiry = time.Now().Add(-time.Minute)
			f.control.UpdateNode(node)
			found = true
		}
	}
	return found
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(30 * time.Second); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}

func TestEndToEnd(t *testing.T) {
	f := startFixture(t)
	f.control.RequireAuth = true
	dir := t.TempDir()
	cfg := Config{Dir: dir, Key: make([]byte, 32), Hostname: "wizard-iphone", ControlURL: f.url, RootCA: string(f.rootPEM)}
	n := New(cfg)
	n.SetBox(boxName)
	if err := n.Start(); err != nil {
		t.Fatal(err)
	}
	defer n.closeNode()

	// First run: a sign-in page, and nothing gets through before it.
	waitFor(t, "sign-in page", func() bool { return n.Status().AuthURL != "" })
	if _, err := n.dial(context.Background(), "tcp", boxName+":8796"); err == nil {
		t.Fatal("dialled before sign-in")
	}
	res, err := http.Get(n.Status().AuthURL)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	waitFor(t, "running with the Wizard", func() bool { s := n.Status(); return s.State == "Running" && s.HasBox && s.Login != "" })
	t.Logf("signed in as %s", n.Status().Login)

	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(f.rootPEM)
	get := func(target string) (int, string) {
		t.Helper()
		st := n.Status()
		proxy, _ := url.Parse(fmt.Sprintf("http://app:%s@127.0.0.1:%d", st.Pass, st.Port))
		c := &http.Client{Timeout: 20 * time.Second, Transport: &http.Transport{Proxy: http.ProxyURL(proxy), TLSClientConfig: &tls.Config{RootCAs: pool}, DisableKeepAlives: true}}
		res, err := c.Get(target)
		if err != nil {
			return 0, err.Error()
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b)
	}
	health := "https://" + boxName + ":8796/wizard/health"
	if code, body := get(health); code != 200 {
		t.Fatalf("through the proxy: %d %s", code, body)
	}

	// Media relay: cookie added, ranges work, redirects are passed back and never followed.
	local, err := n.MediaURL("https://"+boxName+":8796/media/song.mp3", "session=owner")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(local, "http://127.0.0.1:") || !strings.HasSuffix(local, "/song.mp3") {
		t.Fatalf("local address %s", local)
	}
	req, _ := http.NewRequest("GET", local, nil)
	req.Header.Set("Range", "bytes=2-5")
	res, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 206 || string(b) != "2345" || res.Header.Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("range: %d %q %s", res.StatusCode, b, res.Header.Get("Content-Type"))
	}
	away, _ := n.MediaURL("https://"+boxName+":8796/media/away", "session=owner")
	noFollow := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if res, err = noFollow.Get(away); err != nil || res.StatusCode != 302 || res.Header.Get("Location") != "" {
		t.Fatalf("redirect: %v %v", res, err)
	}
	res.Body.Close()
	if res, err = http.Get(local[:strings.Index(local[7:], "/")+7] + "/guess/song.mp3"); err != nil || res.StatusCode != 404 {
		t.Fatalf("unknown key: %v %v", res, err)
	}
	res.Body.Close()

	// Suspension: the listeners are replaced on the same ports; a rebuilt node keeps the sign-in.
	port := n.Status().Port
	n.Relisten()
	if n.Status().Port != port {
		t.Fatal("port changed")
	}
	n.Rebind()
	if ms := n.Probe(8796); ms < 0 {
		t.Fatal("probe after rebind")
	}
	n.Rebuild()
	waitFor(t, "rebuilt node", func() bool { return n.Status().State == "Running" })
	if code, body := get(health); code != 200 {
		t.Fatalf("after rebuild: %d %s", code, body)
	}

	// A new launch needs no sign-in.
	n.closeNode()
	again := New(cfg)
	if !again.HasState() {
		t.Fatal("no saved state")
	}
	again.SetBox(boxName)
	if err := again.Start(); err != nil {
		t.Fatal(err)
	}
	defer again.closeNode()
	waitFor(t, "second launch", func() bool { return again.Status().State == "Running" })
	if raw, _ := os.ReadFile(filepath.Join(dir, "state.sealed")); strings.Contains(string(raw), "privkey") || len(raw) == 0 {
		t.Fatal("state is not sealed")
	}

	// Signing out forgets it.
	again.Logout()
	if again.HasState() || again.Status().State != "off" {
		t.Fatal("still signed in")
	}
}

// TestRig keeps the fake running for the iOS Simulator: RIG=<folder> go test -run TestRig -timeout 0 ./tailnet
func TestRig(t *testing.T) {
	out := os.Getenv("RIG")
	if out == "" {
		t.Skip("set RIG to a folder to run the Simulator rig")
	}
	f := startFixture(t)
	f.control.RequireAuth = true
	os.WriteFile(filepath.Join(out, "root.pem"), f.rootPEM, 0o600)
	os.WriteFile(filepath.Join(out, "control"), []byte(f.url), 0o600)
	// Files in the folder steer it: boxoff (the Wizard goes off), expire (every sign-in expires), stop.
	asked := func(name string) bool {
		_, err := os.Stat(filepath.Join(out, name))
		return err == nil && os.Remove(filepath.Join(out, name)) == nil
	}
	for i := 0; i < 1800; i++ {
		switch {
		case asked("boxoff"):
			f.box.Close()
		case asked("expire"):
			f.expire("wizard-iphone")
		case asked("stop"):
			return
		}
		time.Sleep(time.Second)
	}
}
