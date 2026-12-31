package tailnet

import (
	"net/http"
	"testing"
	"time"
)

// An expired sign-in must show as NeedsLogin with a sign-in page, both while running and on the next launch.
func TestExpiredSignIn(t *testing.T) {
	f := startFixture(t)
	f.control.RequireAuth = true
	cfg := Config{Dir: t.TempDir(), Key: make([]byte, 32), Hostname: "wizard-iphone", ControlURL: f.url, RootCA: string(f.rootPEM)}
	signIn := func(n *Node) {
		t.Helper()
		waitFor(t, "sign-in page", func() bool { s := n.Status(); return s.State == "NeedsLogin" && s.AuthURL != "" })
		res, err := http.Get(n.Status().AuthURL)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
	}
	n := New(cfg)
	n.SetBox(boxName)
	if err := n.Start(); err != nil {
		t.Fatal(err)
	}
	signIn(n)
	waitFor(t, "running", func() bool { return n.Status().State == "Running" })

	if !f.expire(cfg.Hostname) {
		t.Fatal("no phone node")
	}
	waitFor(t, "expiry noticed while running", func() bool { s := n.Status(); return s.State == "NeedsLogin" && s.AuthURL != "" })

	n.closeNode()
	again := New(cfg)
	again.SetBox(boxName)
	if err := again.Start(); err != nil {
		t.Fatal(err)
	}
	defer again.closeNode()
	for i := 0; i < 20; i++ {
		s := again.Status()
		t.Logf("relaunch after expiry: state=%s page=%v", s.State, s.AuthURL != "")
		if s.State == "NeedsLogin" && s.AuthURL != "" {
			signIn(again)
			waitFor(t, "signed in again", func() bool { s := again.Status(); return s.State == "Running" && s.HasBox })
			return
		}
		time.Sleep(500 * time.Millisecond)
	}
	t.Fatal("an expired sign-in is not noticed on the next launch")
}
