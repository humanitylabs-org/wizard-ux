// Package tailnet is the Tailscale node inside the Wizard app: a userspace node (no VPN), an authenticated proxy on
// 127.0.0.1 for the web view and URLSession, and a relay for the media player, which takes no proxy. Both reach the
// owner's Wizard and nothing else.
package tailnet

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"tailscale.com/envknob"
	"tailscale.com/logtail"
	"tailscale.com/net/netns"
	"tailscale.com/tsnet"
)

type Config struct {
	Dir      string // private app folder for the node
	Key      []byte // 32 bytes, kept in the Keychain; seals the state file
	Hostname string // how this phone shows up in the owner's Tailscale
	// Tests only: a fake coordination server on this machine, and the certificate of the fake Wizard.
	ControlURL string
	RootCA     string
}

type Status struct {
	State   string `json:"state"`   // off, starting, NeedsLogin, Running, …
	AuthURL string `json:"authURL"` // Tailscale's sign-in page while NeedsLogin
	Login   string `json:"login"`   // the signed-in account
	HasBox  bool   `json:"hasBox"`  // the Wizard's name is on this account's network
	Port    int    `json:"port"`    // the proxy on 127.0.0.1
	Pass    string `json:"password"`
}

type Node struct {
	mu      sync.Mutex
	cfg     Config
	box     string // the Wizard's DNS name, lower case
	srv     *tsnet.Server
	status  Status
	proxy   net.Listener
	relay   *relay
	pass    string
	started bool
}

func New(cfg Config) *Node {
	envknob.SetNoLogsNoSupport() // nothing about the owner's network leaves the phone for Tailscale's log service
	logtail.Disable()
	if cfg.ControlURL != "" {
		netns.SetEnabled(false) // the fake server is on loopback
	}
	n := &Node{cfg: cfg, pass: NewPassword(), status: Status{State: "off"}}
	n.relay = newRelay(n)
	return n
}

// HasState says whether this phone signed in before (the sealed state file exists).
func (n *Node) HasState() bool {
	_, err := os.Stat(n.statePath())
	return err == nil
}

func (n *Node) statePath() string { return filepath.Join(n.cfg.Dir, "state.sealed") }

func (n *Node) SetBox(host string) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.box = clean(host)
}

func (n *Node) Box() string {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.box
}

func clean(host string) string { return strings.ToLower(strings.TrimSuffix(host, ".")) }

// Allowed: only the Wizard, on any of its ports.
func (n *Node) Allowed(hostport string) bool {
	h, _, err := net.SplitHostPort(hostport)
	box := n.Box()
	return err == nil && box != "" && clean(h) == box
}

// Start brings the node up (idempotent) and opens the proxy and the media relay.
func (n *Node) Start() error {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.proxy == nil {
		if err := n.listenLocked(0); err != nil {
			return err
		}
		if err := n.relay.listen(0); err != nil {
			return err
		}
	}
	if n.srv != nil {
		return nil
	}
	return n.startLocked()
}

func (n *Node) startLocked() error {
	if err := os.MkdirAll(n.cfg.Dir, 0o700); err != nil {
		return err
	}
	store, err := openStore(n.statePath(), n.cfg.Key)
	if err != nil {
		return fmt.Errorf("state: %w", err)
	}
	s := &tsnet.Server{
		Dir:        filepath.Join(n.cfg.Dir, "node"),
		Store:      store,
		Hostname:   n.cfg.Hostname,
		ControlURL: n.cfg.ControlURL,
		Logf:       func(string, ...any) {},
		UserLogf:   func(string, ...any) {},
	}
	if err := s.Start(); err != nil {
		return err
	}
	n.srv = s
	n.status = Status{State: "starting"}
	go n.watch(s)
	return nil
}

// watch mirrors the node's state until this node is replaced or stopped.
func (n *Node) watch(s *tsnet.Server) {
	lc, err := s.LocalClient()
	if err != nil {
		log.Printf("local client: %v", err)
		return
	}
	asked := false
	for n.server() == s {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		st, err := lc.Status(ctx)
		if err == nil {
			if st.BackendState == "NeedsLogin" && st.AuthURL == "" && !asked {
				asked = true
				_ = lc.StartLoginInteractive(ctx)
			}
			if st.BackendState != "NeedsLogin" {
				asked = false
			}
			next := Status{State: st.BackendState, AuthURL: st.AuthURL}
			if st.BackendState == "Running" {
				if st.Self != nil {
					next.Login = st.User[st.Self.UserID].LoginName
				}
				box := n.Box()
				for _, p := range st.Peer {
					if clean(p.DNSName) == box {
						next.HasBox = true
					}
				}
			}
			n.mu.Lock()
			if n.srv == s {
				if next.State != n.status.State {
					log.Printf("node %s -> %s", n.status.State, next.State)
				}
				n.status = next
			}
			n.mu.Unlock()
		}
		cancel()
		time.Sleep(500 * time.Millisecond)
	}
}

func (n *Node) server() *tsnet.Server {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.srv
}

func (n *Node) Status() Status {
	n.mu.Lock()
	defer n.mu.Unlock()
	st := n.status
	st.Pass = n.pass
	if n.proxy != nil {
		st.Port = n.proxy.Addr().(*net.TCPAddr).Port
	}
	return st
}

// dial waits for a node that is still coming up (first load after launch) and never blocks for long otherwise:
// tsnet.Dial hangs while the node needs a sign-in.
func (n *Node) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	for {
		n.mu.Lock()
		s, state := n.srv, n.status.State
		n.mu.Unlock()
		if s != nil && state == "Running" {
			dctx, dcancel := context.WithTimeout(ctx, 8*time.Second)
			defer dcancel()
			return s.Dial(dctx, network, addr)
		}
		if state == "NeedsLogin" {
			return nil, errors.New("sign in needed")
		}
		select {
		case <-ctx.Done():
			return nil, fmt.Errorf("not connected yet (%s)", state)
		case <-time.After(100 * time.Millisecond):
		}
	}
}

func (n *Node) listenLocked(port int) error {
	l, err := net.Listen("tcp", netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), uint16(port)).String())
	if err != nil {
		return err
	}
	n.proxy = l
	p := &Proxy{Dial: n.dial, Password: n.pass, Allow: n.Allowed, Log: log.Printf}
	go func() { _ = http.Serve(l, p) }()
	return nil
}

// Relisten replaces the loopback listeners on the same ports: iOS can take them away while the app is suspended.
// It reports whether the old proxy was still answering.
func (n *Node) Relisten() bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.proxy == nil {
		return false
	}
	port := n.proxy.Addr().(*net.TCPAddr).Port
	alive := false
	if c, err := net.DialTimeout("tcp", n.proxy.Addr().String(), time.Second); err == nil {
		alive = true
		c.Close()
	}
	n.proxy.Close()
	for i := 0; i < 10; i++ {
		if err := n.listenLocked(port); err == nil {
			break
		}
		time.Sleep(200 * time.Millisecond)
	}
	n.relay.relisten()
	return alive
}

// Probe dials the Wizard through the node, waiting a few seconds for one that is still coming up: milliseconds, or -1.
func (n *Node) Probe(port int) int {
	box := n.Box()
	if n.server() == nil || box == "" {
		return -1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	t := time.Now()
	c, err := n.dial(ctx, "tcp", net.JoinHostPort(box, fmt.Sprint(port)))
	if err != nil {
		log.Printf("probe failed after %d ms: %v", time.Since(t).Milliseconds(), err)
		return -1
	}
	c.Close()
	return int(time.Since(t).Milliseconds())
}

// Rebind makes the node find its paths again after a network change or suspension.
func (n *Node) Rebind() {
	s := n.server()
	if s == nil {
		return
	}
	lc, err := s.LocalClient()
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, action := range []string{"rebind", "restun"} {
		if err := lc.DebugAction(ctx, action); err != nil {
			log.Printf("%s: %v", action, err)
		}
	}
}

// Rebuild throws the node away and starts a new one on the same sign-in.
func (n *Node) Rebuild() {
	n.closeNode()
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.srv == nil {
		if err := n.startLocked(); err != nil {
			log.Printf("rebuild: %v", err)
		}
	}
}

func (n *Node) closeNode() {
	n.mu.Lock()
	old := n.srv
	n.srv, n.status = nil, Status{State: "off"}
	n.mu.Unlock()
	if old == nil {
		return
	}
	done := make(chan struct{})
	go func() { old.Close(); close(done) }()
	select {
	case <-done:
	case <-time.After(8 * time.Second):
		log.Printf("old node still closing after 8 s")
	}
}

// Logout removes this phone from the owner's Tailscale and forgets the sign-in.
func (n *Node) Logout() {
	if s := n.server(); s != nil {
		if lc, err := s.LocalClient(); err == nil {
			ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
			if err := lc.Logout(ctx); err != nil {
				log.Printf("logout: %v", err)
			}
			cancel()
		}
	}
	n.closeNode()
	_ = os.Remove(n.statePath())
	_ = os.RemoveAll(filepath.Join(n.cfg.Dir, "node"))
}

func (n *Node) tlsConfig() *tls.Config {
	if n.cfg.RootCA == "" {
		return nil
	}
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM([]byte(n.cfg.RootCA))
	return &tls.Config{RootCAs: pool}
}
