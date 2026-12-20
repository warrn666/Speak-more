//go:build windows && amd64

package main

import (
	"encoding/json"
	"syscall"
	"unsafe"
)

var (
	credRead   = advapi32.NewProc("CredReadW")
	credWrite  = advapi32.NewProc("CredWriteW")
	credDelete = advapi32.NewProc("CredDeleteW")
	credFree   = advapi32.NewProc("CredFree")
)

// CREDENTIALW。通用凭据的 blob 是本程序自己的 UTF-8 字节。
type credential struct {
	flags, kind     uint32
	target, comment *uint16
	written         syscall.Filetime
	size            uint32
	blob            *byte
	persist, count  uint32
	attributes      uintptr
	alias, user     *uint16
}

const (
	credGeneric      = 1
	credLocalMachine = 2
	notFound         = syscall.Errno(1168)
)

func probeSecrets() capability {
	if credRead.Find() == nil && credWrite.Find() == nil && credDelete.Find() == nil && credFree.Find() == nil {
		if _, ok := secret(command{Cmd: "secretGet", Provider: "_probe"}); ok {
			return available("keychain")
		}
	}
	return unavailable("no_credential_manager")
}
func secret(c command) (*string, bool) {
	if c.Provider == "" {
		return nil, false
	}
	name, err := syscall.UTF16PtrFromString("io.github.warrn666.VoiceInput/" + c.Provider)
	if err != nil {
		return nil, false
	}
	switch c.Cmd {
	case "secretSet":
		var value *string
		if json.Unmarshal(c.Value, &value) != nil || value == nil || len(*value) == 0 || len(*value) > 2560 {
			return nil, false
		}
		data := []byte(*value)
		defer clear(data)
		entry := credential{kind: credGeneric, target: name, size: uint32(len(data)), blob: &data[0], persist: credLocalMachine, user: utf16Ptr("SpeakMore")}
		r, _, _ := credWrite.Call(uintptr(unsafe.Pointer(&entry)), 0)
		return nil, r != 0
	case "secretDelete":
		r, _, err := credDelete.Call(uintptr(unsafe.Pointer(name)), credGeneric, 0)
		return nil, r != 0 || err == notFound
	case "secretGet":
		var entry *credential
		r, _, err := credRead.Call(uintptr(unsafe.Pointer(name)), credGeneric, 0, uintptr(unsafe.Pointer(&entry)))
		if r == 0 {
			return nil, err == notFound
		}
		defer credFree.Call(uintptr(unsafe.Pointer(entry)))
		value := string(unsafe.Slice(entry.blob, entry.size))
		return &value, true
	}
	return nil, false
}
