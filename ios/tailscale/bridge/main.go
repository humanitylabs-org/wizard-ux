// The C interface the iPhone app calls. Strings returned here are freed by the caller with TSFree.
package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"encoding/hex"
	"encoding/json"
	"log"
	"os"
	"sync"
	"unsafe"

	"ai.wizards/tailnet/tailnet"
)

var (
	mu   sync.Mutex
	node *tailnet.Node
)

func current() *tailnet.Node {
	mu.Lock()
	defer mu.Unlock()
	return node
}

// TSConfigure is called once per launch, before anything else. logPath receives this library's log lines.
//
//export TSConfigure
func TSConfigure(dir, keyHex, hostname, logPath, controlURL *C.char) C.int {
	mu.Lock()
	defer mu.Unlock()
	if node != nil {
		return 1
	}
	key, err := hex.DecodeString(C.GoString(keyHex))
	if err != nil || len(key) != 32 {
		return 0
	}
	if f, err := os.OpenFile(C.GoString(logPath), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
		log.SetOutput(f)
		log.SetFlags(log.LstdFlags | log.LUTC)
		log.SetPrefix("tailnet ")
	}
	node = tailnet.New(tailnet.Config{
		Dir: C.GoString(dir), Key: key, Hostname: C.GoString(hostname),
		ControlURL: C.GoString(controlURL),
	})
	return 1
}

//export TSHasState
func TSHasState() C.int {
	if n := current(); n != nil && n.HasState() {
		return 1
	}
	return 0
}

//export TSSetBox
func TSSetBox(host *C.char) {
	if n := current(); n != nil {
		n.SetBox(C.GoString(host))
	}
}

//export TSStart
func TSStart() C.int {
	if n := current(); n != nil {
		if err := n.Start(); err != nil {
			log.Printf("start: %v", err)
			return 0
		}
		return 1
	}
	return 0
}

//export TSStatus
func TSStatus() *C.char {
	st := tailnet.Status{State: "off"}
	if n := current(); n != nil {
		st = n.Status()
	}
	b, _ := json.Marshal(st)
	return C.CString(string(b))
}

//export TSRelisten
func TSRelisten() C.int {
	if n := current(); n != nil && n.Relisten() {
		return 1
	}
	return 0
}

//export TSProbe
func TSProbe(port C.int) C.int {
	if n := current(); n != nil {
		return C.int(n.Probe(int(port)))
	}
	return -1
}

//export TSRebind
func TSRebind() {
	if n := current(); n != nil {
		n.Rebind()
	}
}

//export TSRebuild
func TSRebuild() {
	if n := current(); n != nil {
		n.Rebuild()
	}
}

//export TSLogout
func TSLogout() {
	if n := current(); n != nil {
		n.Logout()
	}
}

// TSMediaURL returns a 127.0.0.1 address for one Wizard media URL, or "".
//
//export TSMediaURL
func TSMediaURL(target, cookie *C.char) *C.char {
	out := ""
	if n := current(); n != nil {
		if u, err := n.MediaURL(C.GoString(target), C.GoString(cookie)); err == nil {
			out = u
		}
	}
	return C.CString(out)
}

//export TSFree
func TSFree(p *C.char) { C.free(unsafe.Pointer(p)) }

func main() {}
