package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"time"
)

type windowID struct {
	handle      uintptr
	pid, thread uint32
}

type windowSystem interface {
	foreground() windowID
	activate(windowID)
	matches(windowID) bool
	isMinimized(windowID) bool
	minimize(windowID)
	waitForInput(windowID) bool
}

type targetWindow struct {
	windows windowSystem
	saved   windowID
	token   string
}

func (t *targetWindow) capture() string {
	if t == nil {
		return ""
	}
	t.token = ""
	t.saved = t.windows.foreground()
	var nonce [16]byte
	if t.saved.handle != 0 {
		if _, err := rand.Read(nonce[:]); err == nil {
			t.token = hex.EncodeToString(nonce[:])
		}
	}
	return t.token
}

type copyFunc func(text string, paste bool, verify func() bool) bool

func (t *targetWindow) write(c command, copyText copyFunc) (reason string, focusRestored bool) {
	var token string
	if t == nil || t.token == "" || json.Unmarshal(c.Target, &token) != nil || t.token != token {
		return "failed", true
	}
	t.token = ""
	if c.Text == "" || c.Mode != "shortcut" || copyText == nil {
		return "failed", true
	}
	if !t.windows.matches(t.saved) {
		return "missing", true
	}
	// 给输入确认和切回留出一秒，避免剪贴板延迟渲染后再发送迟到的按键。
	deadline := time.Now().Add(2 * time.Second)
	focused := func() bool { return time.Now().Before(deadline) && t.windows.foreground() == t.saved }
	previous := t.windows.foreground()
	if previous.handle == 0 {
		return "failed", true
	}
	switched := previous != t.saved
	minimized := switched && t.windows.isMinimized(t.saved)
	if switched {
		t.windows.activate(t.saved)
	}
	ok := focused() && copyText(c.Text, true, focused)
	if ok && switched {
		ok = t.windows.waitForInput(t.saved)
	}
	// 切回和恢复最小化都不能改变已经确认的写入结果。
	focusRestored = true
	if switched {
		t.windows.activate(previous)
		if minimized && t.windows.matches(t.saved) {
			t.windows.minimize(t.saved)
		}
		focusRestored = t.windows.foreground() == previous
	}
	if !ok {
		if !t.windows.matches(t.saved) {
			return "missing", focusRestored
		}
		return "failed", focusRestored
	}
	return "", focusRestored
}
