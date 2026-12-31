package tailnet

import (
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// relay serves the Wizard's media to the phone's player, which ignores proxies. The app registers one Wizard URL with
// the login cookie it needs and gets back an unguessable 127.0.0.1 address for exactly that URL.
type relay struct {
	node *Node
	mu   sync.Mutex
	ln   net.Listener
	urls map[string]relayTarget
	keys []string // oldest first, so the table stays small
}

type relayTarget struct{ url, cookie string }

const relayKeep = 50

func newRelay(n *Node) *relay { return &relay{node: n, urls: map[string]relayTarget{}} }

func (r *relay) listen(port int) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	l, err := net.ListenTCP("tcp", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: port})
	if err != nil {
		return err
	}
	r.ln = l
	go func() { _ = http.Serve(l, r) }()
	return nil
}

func (r *relay) relisten() {
	r.mu.Lock()
	old := r.ln
	r.mu.Unlock()
	if old == nil {
		return
	}
	port := old.Addr().(*net.TCPAddr).Port
	old.Close()
	for i := 0; i < 10; i++ {
		if r.listen(port) == nil {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
}

// MediaURL returns a local address for one https URL on the Wizard.
func (n *Node) MediaURL(target, cookie string) (string, error) {
	u, err := url.Parse(target)
	if err != nil || u.Scheme != "https" || clean(u.Hostname()) != n.Box() {
		return "", errors.New("not this Wizard")
	}
	r := n.relay
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ln == nil {
		return "", errors.New("not started")
	}
	key := NewPassword()
	r.urls[key] = relayTarget{u.String(), cookie}
	r.keys = append(r.keys, key)
	if len(r.keys) > relayKeep {
		delete(r.urls, r.keys[0])
		r.keys = r.keys[1:]
	}
	// The path's last part is kept: the player reads the file type from it.
	name := u.Path[strings.LastIndex(u.Path, "/")+1:]
	return "http://" + r.ln.Addr().String() + "/" + key + "/" + url.PathEscape(name), nil
}

func (r *relay) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	key, _, _ := strings.Cut(strings.TrimPrefix(req.URL.Path, "/"), "/")
	r.mu.Lock()
	t, ok := r.urls[key]
	r.mu.Unlock()
	if !ok || (req.Method != http.MethodGet && req.Method != http.MethodHead) {
		http.NotFound(w, req)
		return
	}
	out, err := http.NewRequestWithContext(req.Context(), req.Method, t.url, nil)
	if err != nil {
		http.Error(w, "bad target", http.StatusBadGateway)
		return
	}
	for _, h := range []string{"Range", "If-Range", "Accept"} {
		if v := req.Header.Get(h); v != "" {
			out.Header.Set(h, v)
		}
	}
	if t.cookie != "" {
		out.Header.Set("Cookie", t.cookie)
	}
	// Redirects are never followed: the login cookie stays with this Wizard.
	tr := &http.Transport{DialContext: r.node.dial, TLSClientConfig: r.node.tlsConfig(), ForceAttemptHTTP2: true, DisableKeepAlives: true}
	res, err := tr.RoundTrip(out)
	if err != nil {
		log.Printf("relay: %v", err)
		http.Error(w, "upstream", http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	for _, h := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"} {
		if v := res.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(res.StatusCode)
	_, _ = io.Copy(w, res.Body)
}
