package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func request(t *testing.T, s services, line string) event {
	t.Helper()
	var out bytes.Buffer
	serve(strings.NewReader(line+"\n"), &out, capabilities{}, s.handle)
	dec := json.NewDecoder(&out)
	var ready, reply event
	if dec.Decode(&ready) != nil || dec.Decode(&reply) != nil || dec.More() {
		t.Fatalf("命令 %s 应有一条回执，得到 %v", line, reply)
	}
	return reply
}

func capture(t *testing.T, s services) string {
	t.Helper()
	e := request(t, s, `{"cmd":"captureTarget","id":21}`)
	token, ok := e["target"].(string)
	if !ok || token == "" || e["event"] != "targetCaptured" || e["id"] != 21.0 || e["reason"] != nil {
		t.Fatal(e)
	}
	return token
}
func writeBack(t *testing.T, s services, token, reason string) event {
	t.Helper()
	e := request(t, s, fmt.Sprintf(`{"cmd":"pasteTarget","id":23,"target":%q,"mode":"shortcut","text":"明天见 👋"}`, token))
	if e["event"] != "targetPasted" || e["id"] != 23.0 || e["ok"] != (reason == "") || (reason != "" && e["reason"] != reason) || (reason == "" && e["reason"] != nil) {
		t.Fatal(e)
	}
	return e
}

func TestTargetUnavailable(t *testing.T) {
	s := services{}
	e := request(t, s, `{"cmd":"captureTarget","id":21}`)
	if token, ok := e["target"]; !ok || token != nil || e["event"] != "targetCaptured" || e["reason"] != "failed" {
		t.Fatal(e)
	}
	writeBack(t, s, "unknown", "failed")
}

type testWindows struct {
	minimized bool
	scenario  string
	replaced  *windowID
	active    windowID
	written   []windowID
	switched  []windowID
}

func (w *testWindows) foreground() windowID { return w.active }
func (w *testWindows) activate(id windowID) {
	if id == editor && w.scenario == "激活时关闭" {
		w.replaced = &windowID{}
		return
	}
	if id == editor && w.scenario == "无法激活" || id == browser && w.scenario == "无法切回" {
		return
	}
	w.switched = append(w.switched, id)
	w.active = id
	if id == editor {
		w.minimized = false
	}
}
func (w *testWindows) services() services {
	return services{target: &targetWindow{windows: w}, copyText: func(text string, paste bool, verify func() bool) bool {
		if w.scenario == "发送前切窗" {
			w.active = windowID{handle: 3, pid: 30, thread: 31}
		}
		if w.scenario == "输入失败" {
			return false
		}
		if !paste || text != "明天见 👋" || !verify() {
			return false
		}
		w.written = append(w.written, w.active)
		return true
	}}
}

var editor = windowID{handle: 1, pid: 10, thread: 11}
var browser = windowID{handle: 2, pid: 20, thread: 21}

func TestTargetTokenLifetime(t *testing.T) {
	w := &testWindows{active: editor}
	s := w.services()
	old := capture(t, s)
	current := capture(t, s)
	writeBack(t, s, old, "failed")
	writeBack(t, s, current, "")
	writeBack(t, s, current, "failed")
	token := capture(t, s)
	w.active = windowID{}
	e := request(t, s, `{"cmd":"captureTarget","id":24}`)
	if e["target"] != nil || e["reason"] != "failed" {
		t.Fatal(e)
	}
	w.active = editor
	writeBack(t, s, token, "failed")
	if len(w.switched) != 0 || len(w.written) != 1 || w.written[0] != editor {
		t.Fatal(w)
	}
}

func TestWriteBackAfterSwitch(t *testing.T) {
	w := &testWindows{active: editor}
	s := w.services()
	token := capture(t, s)
	w.active = browser
	e := writeBack(t, s, token, "")
	if e["focusRestored"] != true || w.active != browser || len(w.written) != 1 || w.written[0] != editor {
		t.Fatal(w)
	}
}

func TestClosedOrReusedTarget(t *testing.T) {
	for _, replacement := range []windowID{{}, {handle: editor.handle, pid: 999, thread: editor.thread}} {
		w := &testWindows{active: editor}
		s := w.services()
		token := capture(t, s)
		w.active = browser
		w.replaced = &replacement
		writeBack(t, s, token, "missing")
		writeBack(t, s, token, "failed")
		if len(w.switched) != 0 || len(w.written) != 0 || w.active != browser {
			t.Fatal(w)
		}
	}
}

func (w *testWindows) matches(id windowID) bool {
	return id.handle != editor.handle || w.replaced == nil || id == *w.replaced
}

func TestWriteBackWithoutFocusRestore(t *testing.T) {
	w := &testWindows{active: editor, scenario: "无法切回"}
	s := w.services()
	token := capture(t, s)
	w.active = browser
	e := writeBack(t, s, token, "")
	if e["focusRestored"] != false || len(w.written) != 1 || w.written[0] != editor {
		t.Fatal(e, w)
	}
	writeBack(t, s, token, "failed")
}

func TestWriteBackFailure(t *testing.T) {
	for _, scenario := range []string{"无法激活", "发送前切窗", "输入失败", "激活时关闭"} {
		t.Run(scenario, func(t *testing.T) {
			w := &testWindows{active: editor, scenario: scenario}
			s := w.services()
			token := capture(t, s)
			w.active = browser
			reason := "failed"
			if scenario == "激活时关闭" {
				reason = "missing"
			}
			writeBack(t, s, token, reason)
			writeBack(t, s, token, "failed")
			if len(w.written) != 0 || w.active != browser {
				t.Fatal(w)
			}
		})
	}
}

func TestMinimizedTarget(t *testing.T) {
	w := &testWindows{active: editor}
	s := w.services()
	token := capture(t, s)
	w.active = browser
	w.minimized = true
	writeBack(t, s, token, "")
	if !w.minimized || w.active != browser || len(w.written) != 1 || w.written[0] != editor {
		t.Fatal(w)
	}
}

func (w *testWindows) isMinimized(id windowID) bool { return id == editor && w.minimized }
func (w *testWindows) minimize(id windowID) {
	if id == editor {
		w.minimized = true
	}
}

func TestInvalidTargetRequest(t *testing.T) {
	w := &testWindows{active: editor}
	s := w.services()
	token := capture(t, s)
	for _, line := range []string{
		`{"cmd":"pasteTarget","id":25,"mode":"shortcut","text":"成品","target":123}`,
		fmt.Sprintf(`{"cmd":"pasteTarget","id":25,"target":%q,"mode":"direct","text":"成品"}`, token),
	} {
		e := request(t, s, line)
		if e["event"] != "targetPasted" || e["ok"] != false || e["reason"] != "failed" {
			t.Fatal(e)
		}
	}
	writeBack(t, s, token, "failed")
	if len(w.written) > 0 {
		t.Fatal(w)
	}
}

func TestTargetNotRespondingAfterInput(t *testing.T) {
	w := &testWindows{active: editor, scenario: "写入后无响应"}
	s := w.services()
	token := capture(t, s)
	w.active = browser
	writeBack(t, s, token, "failed")
	if w.active != browser || len(w.written) != 1 || w.written[0] != editor {
		t.Fatal(w)
	}
}

func (w *testWindows) waitForInput(id windowID) bool {
	return w.scenario != "写入后无响应" && w.active == id
}
