package tailnet

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"sync"

	"tailscale.com/ipn"
)

// sealedStore keeps the node's private keys encrypted with a key the app holds in the Keychain (tsnet's own file
// store is plain text).
type sealedStore struct {
	mu   sync.Mutex
	path string
	aead cipher.AEAD
	m    map[ipn.StateKey][]byte
}

func openStore(path string, key []byte) (*sealedStore, error) {
	if len(key) != 32 {
		return nil, errors.New("key must be 32 bytes")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	s := &sealedStore{path: path, aead: aead, m: map[ipn.StateKey][]byte{}}
	sealed, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	// A file this key can't open (app restored onto another phone) means signing in again, not a dead app.
	if len(sealed) > aead.NonceSize() {
		if plain, err := aead.Open(nil, sealed[:aead.NonceSize()], sealed[aead.NonceSize():], nil); err == nil {
			if json.Unmarshal(plain, &s.m) == nil {
				return s, nil
			}
		}
	}
	s.m = map[ipn.StateKey][]byte{}
	return s, nil
}

func (s *sealedStore) ReadState(id ipn.StateKey) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.m[id]
	if !ok {
		return nil, ipn.ErrStateNotExist
	}
	return slices.Clone(v), nil
}

func (s *sealedStore) WriteState(id ipn.StateKey, v []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.m[id] = slices.Clone(v)
	plain, err := json.Marshal(s.m)
	if err != nil {
		return err
	}
	nonce := make([]byte, s.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, s.aead.Seal(nonce, nonce, plain, nil), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}
