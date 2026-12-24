//go:build !embed

package web

import (
	"io/fs"
	"os"
)

// DistFS serves ./web/dist from disk in non-embedded builds if present.
func DistFS() fs.FS {
	info, err := os.Stat("./web/dist")
	if err != nil || !info.IsDir() {
		return nil
	}
	return os.DirFS("./web/dist")
}
