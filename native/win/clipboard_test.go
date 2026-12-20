package main

import (
	"maps"
	"testing"
	"time"
)

// 模拟系统剪贴板和时钟。格式 13 为 CF_UNICODETEXT，0xc001 代表注册的富文本格式。
type testClipboard struct {
	scenario string
	onClose  func()
	formats  map[int]string
	version  uint32
	ours     bool
	timers   []func()
	pasted   string
}

func (c *testClipboard) open() bool { return true }
func (c *testClipboard) close() {
	if c.onClose != nil {
		c.onClose()
	}
	if c.scenario == "剪贴板已变" {
		c.putText("用户新复制")
		c.ours = false
	}
}
func (c *testClipboard) sequence() uint32 { return c.version }
func (c *testClipboard) owned() bool      { return c.ours }
func (c *testClipboard) putText(text string) bool {
	if c.scenario == "写入失败" {
		return false
	}
	c.formats = map[int]string{13: text}
	c.version++
	c.ours = true
	return true
}
func (c *testClipboard) sendPaste() bool { c.pasted = c.formats[13]; return true }

type testSnapshot struct {
	system  *testClipboard
	formats map[int]string
}

func (s testSnapshot) restore() { s.system.formats = s.formats; s.system.version++ }
func (s testSnapshot) release() {}
func (c *testClipboard) save() clipboardSnapshot {
	if c.scenario == "无法保留原内容" {
		return nil
	}
	return testSnapshot{c, maps.Clone(c.formats)}
}

func (c *testClipboard) services(t *testing.T) services {
	board := &clipboard{system: c, after: func(delay time.Duration, f func()) {
		if delay != 500*time.Millisecond {
			t.Fatalf("恢复延迟 %v", delay)
		}
		c.timers = append(c.timers, f)
	}}
	return services{copyText: board.copyText}
}

const shortcut = `{"cmd":"paste","id":1,"mode":"shortcut","text":"成品"}`

func TestShortcutRestoresClipboard(t *testing.T) {
	for _, before := range []map[int]string{{13: "原文", 0xc001: "富文本", 8: "位图"}, {}} {
		c := &testClipboard{formats: maps.Clone(before), version: 1}
		e := request(t, c.services(t), shortcut)
		if e["ok"] != true || c.pasted != "成品" || c.formats[13] != "成品" || len(c.timers) != 1 {
			t.Fatal(c, e)
		}
		c.timers[0]()
		if !maps.Equal(c.formats, before) {
			t.Fatal(c)
		}
	}
}

func TestNewCopySurvivesDelayedRestore(t *testing.T) {
	for _, scenario := range []string{"用户复制", "用户复制相同内容", "显式复制", "所有者改变"} {
		t.Run(scenario, func(t *testing.T) {
			c := &testClipboard{formats: map[int]string{13: "原文"}, version: 1}
			s := c.services(t)
			request(t, s, shortcut)
			switch scenario {
			case "用户复制":
				c.putText("新复制")
				c.ours = false
			case "用户复制相同内容":
				c.putText("成品")
			case "显式复制":
				request(t, s, `{"cmd":"clipboard","id":2,"text":"手动粘贴"}`)
			case "所有者改变":
				c.ours = false
			}
			want := maps.Clone(c.formats)
			c.timers[0]()
			if !maps.Equal(want, c.formats) || len(c.timers) != 1 {
				t.Fatal(c)
			}
		})
	}
}

func TestConsecutiveShortcutsRestoreOriginal(t *testing.T) {
	c := &testClipboard{formats: map[int]string{13: "最初内容"}, version: 10}
	s := c.services(t)
	request(t, s, shortcut)
	request(t, s, `{"cmd":"paste","id":2,"mode":"shortcut","text":"第二次"}`)
	c.timers[0]()
	if c.formats[13] != "第二次" {
		t.Fatal(c)
	}
	c.timers[1]()
	if c.formats[13] != "最初内容" {
		t.Fatal(c)
	}
}

func TestVerifyBeforeSendingPaste(t *testing.T) {
	for _, scenario := range []string{"剪贴板已变", "焦点已变", "无法保留原内容"} {
		t.Run(scenario, func(t *testing.T) {
			c := &testClipboard{formats: map[int]string{13: "原内容"}, version: 1, scenario: scenario}
			s := c.services(t)
			s.target = &targetWindow{windows: &testWindows{active: editor}}
			if scenario == "焦点已变" {
				c.onClose = func() { s.target.windows.(*testWindows).active = browser }
			}
			writeBack(t, s, capture(t, s), "failed")
			for _, f := range c.timers {
				f()
			}
			want := "原内容"
			if scenario == "剪贴板已变" {
				want = "用户新复制"
			}
			if c.pasted != "" || c.formats[13] != want {
				t.Fatal(c)
			}
		})
	}
}

func (*testClipboard) canPaste() bool { return true }

func TestFailedExplicitCopyKeepsRestore(t *testing.T) {
	c := &testClipboard{formats: map[int]string{13: "原内容"}, version: 10}
	s := c.services(t)
	request(t, s, shortcut)
	c.scenario = "写入失败"
	e := request(t, s, `{"cmd":"clipboard","id":2,"text":"手动粘贴"}`)
	c.timers[0]()
	if e["ok"] != false || c.formats[13] != "原内容" {
		t.Fatal(c, e)
	}
}
