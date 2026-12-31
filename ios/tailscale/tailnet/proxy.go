package tailnet

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"sync"
)

// Proxy is a small authenticated HTTP proxy (CONNECT and absolute form) on 127.0.0.1. CONNECT keeps the page's own
// TLS to the Wizard, so its origin, certificate check and session are the same as without the proxy.
type Proxy struct {
	Dial     func(ctx context.Context, network, addr string) (net.Conn, error)
	Password string                     // new every launch; the user name is always "app"
	Allow    func(hostport string) bool // hostport always has a port
	Log      func(format string, args ...any)

	once sync.Once
	rp   *httputil.ReverseProxy
}

// NewPassword returns a fresh random credential.
func NewPassword() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}

func (p *Proxy) logf(f string, a ...any) {
	if p.Log != nil {
		p.Log(f, a...)
	}
}

func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	want := "Basic " + base64.StdEncoding.EncodeToString([]byte("app:"+p.Password))
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("Proxy-Authorization")), []byte(want)) != 1 {
		w.Header().Set("Proxy-Authenticate", `Basic realm="wizard"`)
		http.Error(w, "proxy authentication required", http.StatusProxyAuthRequired)
		return
	}
	target := r.Host
	if r.Method != http.MethodConnect {
		if !r.URL.IsAbs() || r.URL.Scheme != "http" {
			http.Error(w, "not a proxy request", http.StatusBadRequest)
			return
		}
		target = r.URL.Host
	}
	if _, _, err := net.SplitHostPort(target); err != nil {
		target = net.JoinHostPort(target, "80")
	}
	if p.Allow == nil || !p.Allow(target) {
		p.logf("proxy refused %s", target)
		http.Error(w, "target not allowed", http.StatusForbidden)
		return
	}
	if r.Method == http.MethodConnect {
		p.connect(w, r, target)
		return
	}
	p.once.Do(func() {
		p.rp = &httputil.ReverseProxy{
			Rewrite:   func(*httputil.ProxyRequest) {}, // hop-by-hop headers (Proxy-Authorization too) are stripped
			Transport: &http.Transport{DialContext: p.Dial},
			ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
				http.Error(w, "upstream: "+err.Error(), http.StatusBadGateway)
			},
		}
	})
	p.rp.ServeHTTP(w, r)
}

func (p *Proxy) connect(w http.ResponseWriter, r *http.Request, target string) {
	up, err := p.Dial(r.Context(), "tcp", target)
	if err != nil {
		p.logf("proxy could not reach %s: %v", target, err)
		http.Error(w, "upstream: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer up.Close()
	c, brw, err := w.(http.Hijacker).Hijack()
	if err != nil {
		return
	}
	defer c.Close()
	if _, err := io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n"); err != nil {
		return
	}
	done := make(chan struct{}, 2)
	go func() { io.Copy(up, brw); done <- struct{}{} }()
	go func() { io.Copy(c, up); done <- struct{}{} }()
	<-done
}
