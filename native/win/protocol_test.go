package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestReadyBeforeCommands(t *testing.T) {
	var out bytes.Buffer
	caps := capabilities{
		Hotkeys: available("global"), Paste: available("shortcut"), Selection: available("direct"),
		Recording: unavailable("no_pcm_pipe"), Bar: available("overlay"), Tray: available("menu"),
		Secrets: available("keychain"), Notifications: available("system"), TargetWindow: available("win32"),
	}
	in := strings.NewReader("bad\n" + `{"cmd":"configureShortcuts","id":17,"extra":true}` + "\n")
	serve(in, &out, caps, nil)
	lines := strings.Split(out.String(), "\n")
	if len(lines) != 3 || lines[2] != "" {
		t.Fatal(out.String())
	}
	var ready event
	if json.Unmarshal([]byte(lines[0]), &ready) != nil || ready["event"] != "ready" || ready["version"] != float64(1) || len(ready) != 3 {
		t.Fatal(lines[0])
	}
	report := ready["capabilities"].(map[string]any)
	if len(report) != 9 {
		t.Fatal(report)
	}
	for name, level := range map[string]string{"hotkeys": "global", "paste": "shortcut", "selection": "direct", "recording": "none", "bar": "overlay", "tray": "menu", "secrets": "keychain", "notifications": "system", "targetWindow": "win32"} {
		cap := report[name].(map[string]any)
		if cap["level"] != level || cap["available"] != (level != "none") || level == "none" && cap["reason"] != "no_pcm_pipe" {
			t.Fatal(report)
		}
	}
	var reply event
	if json.Unmarshal([]byte(lines[1]), &reply) != nil || reply["event"] != "configured" || reply["id"] != float64(17) || reply["ok"] != false || reply["reason"] != "unsupported" {
		t.Fatal(lines[1])
	}
}

func TestBindingsUseV1Actions(t *testing.T) {
	var out bytes.Buffer
	k := newKeyboard(func(keyID, heldKey) bool { return true })
	input := `{"cmd":"bind","bindings":[{"id":"dictate","preferred_trigger":"LOGO+h"},{"id":"correct","preferred_trigger":"LOGO+SHIFT+h"},{"id":"cancel"},{"id":"switchScene"},{"id":"unknown"}]}` + "\n"
	serve(strings.NewReader(input), &out, capabilities{Hotkeys: available("global")}, func(c command, emit emitFunc) {
		emit(k.bind(c.Bindings))
		for i, key := range []keyInput{
			{vk: vkRMenu, down: true}, {vk: 0x20, scan: 0x39, down: true}, {vk: 0x20, scan: 0x39}, {vk: vkRMenu},
			{vk: vkRMenu, down: true}, {vk: vkRMenu},
			{vk: vkRMenu, down: true}, {vk: 'T', scan: 0x14, down: true}, {vk: 'T', scan: 0x14}, {vk: vkRMenu},
		} {
			key.time = uint32(i * 500)
			for _, e := range k.press(key).events {
				emit(e)
			}
		}
	})
	dec := json.NewDecoder(&out)
	var ready, bound event
	dec.Decode(&ready)
	if err := dec.Decode(&bound); err != nil {
		t.Fatal(err)
	}
	labels := bound["bindings"].(map[string]any)
	if bound["event"] != "bound" || labels["dictate"] != "右 Alt" || labels["correct"] != "右 Alt+空格" || bound["rejected"].([]any)[0] != "unknown" {
		t.Fatal(bound)
	}
	for _, want := range []struct {
		action string
		down   bool
		ms     float64
	}{{"correct", true, 500}, {"correct", false, 1500}, {"dictate", true, 2000}, {"dictate", false, 2500}} {
		var got event
		if err := dec.Decode(&got); err != nil || got["event"] != "binding" || got["action"] != want.action || got["down"] != want.down || got["timestamp"] != want.ms {
			t.Fatal(got, err)
		}
	}
	if dec.More() {
		t.Fatal("组合键误触发听写")
	}
}

func TestUnavailableReplies(t *testing.T) {
	var out bytes.Buffer
	input := `{"cmd":"paste","mode":"direct","id":1,"text":"明天见 👋"}
{"cmd":"clipboard","id":2,"text":"明天见 👋"}
{"cmd":"selection","id":3}
{"cmd":"secretSet","id":4,"provider":"bailian","value":"example-only"}
{"cmd":"authorize","id":5,"name":"recording"}
{"cmd":"record","id":6}
`
	serve(strings.NewReader(input), &out, capabilities{}, services{}.handle)
	dec := json.NewDecoder(&out)
	var ready event
	dec.Decode(&ready)
	for i, name := range []string{"pasted", "copied", "selection", "secret", "authorized", "recordingError"} {
		var reply event
		if err := dec.Decode(&reply); err != nil || reply["event"] != name || reply["id"] != float64(i+1) {
			t.Fatal(reply, err)
		}
		switch name {
		case "selection":
			if reply["via"] != nil || reply["text"] != "" || reply["reason"] != "unavailable" {
				t.Fatal(reply)
			}
		case "authorized":
			if reply["capability"].(map[string]any)["available"] != false {
				t.Fatal(reply)
			}
		case "recordingError":
			if reply["message"] == nil {
				t.Fatal(reply)
			}
		default:
			if reply["ok"] != false || reply["reason"] == nil || reply["value"] != nil {
				t.Fatal(reply)
			}
		}
	}
}

func TestSecretReplies(t *testing.T) {
	var out bytes.Buffer
	saved := map[string]string{}
	s := services{secret: func(c command) (*string, bool) {
		switch c.Cmd {
		case "secretSet":
			var value string
			if json.Unmarshal(c.Value, &value) != nil {
				return nil, false
			}
			saved[c.Provider] = value
		case "secretDelete":
			delete(saved, c.Provider)
		case "secretGet":
			if v, ok := saved[c.Provider]; ok {
				return &v, true
			}
		}
		return nil, true
	}}
	input := `{"cmd":"secretSet","provider":"bailian","value":"例\n子","id":1}
{"cmd":"secretGet","provider":"bailian","id":2}
{"cmd":"secretDelete","provider":"bailian","id":3}
{"cmd":"secretGet","provider":"bailian","id":4}
`
	serve(strings.NewReader(input), &out, capabilities{}, s.handle)
	dec := json.NewDecoder(&out)
	var ready event
	dec.Decode(&ready)
	for id := 1; id <= 4; id++ {
		var reply event
		if dec.Decode(&reply) != nil || reply["ok"] != true || reply["id"] != float64(id) {
			t.Fatal(reply)
		}
		v, ok := reply["value"]
		if ok != (id%2 == 0) || id == 2 && v != "例\n子" || id == 4 && v != nil {
			t.Fatal(reply)
		}
	}
}

// KBDLLHOOKSTRUCT.time 大约每 49.7 天回绕。跨过边界时仍要让 Node 判定长按。
func TestLongPressAcrossClockWrap(t *testing.T) {
	k := newKeyboard(func(keyID, heldKey) bool { return true })
	k.bind([]bindingRequest{{ID: "dictate"}})
	k.press(keyInput{vk: vkRMenu, down: true, time: 0xfffffc18})
	pair := k.press(keyInput{vk: vkRMenu, time: 1000}).events
	data, _ := json.Marshal(pair)
	var got []struct{ Timestamp int64 }
	if json.Unmarshal(data, &got) != nil || len(got) != 2 || got[1].Timestamp-got[0].Timestamp != 2000 {
		t.Fatal(pair)
	}
}

func TestClipboardAndShortcut(t *testing.T) {
	var out bytes.Buffer
	var clipboard, pasted string
	s := services{copyText: func(text string, paste bool, _ func() bool) bool {
		clipboard = text
		if paste {
			pasted = text
		}
		return true
	}}
	input := `{"cmd":"paste","mode":"shortcut","id":7,"text":"明天见 👋"}
{"cmd":"clipboard","id":8,"text":"单独复制\n第二行"}
{"cmd":"clipboard","id":9,"text":""}
{"cmd":"paste","id":10,"mode":"direct","text":"不碰剪贴板"}
`
	serve(strings.NewReader(input), &out, capabilities{Paste: available("shortcut")}, s.handle)
	if clipboard != "单独复制\n第二行" || pasted != "明天见 👋" {
		t.Fatal("粘贴和单独复制结果不对")
	}
	dec := json.NewDecoder(&out)
	var ready event
	dec.Decode(&ready)
	for i, name := range []string{"pasted", "copied", "copied", "pasted"} {
		var reply event
		if dec.Decode(&reply) != nil || reply["event"] != name || reply["id"] != float64(i+7) || reply["ok"] != (i < 2) {
			t.Fatal(reply)
		}
	}
}

func TestRequestIDs(t *testing.T) {
	var out bytes.Buffer
	input := `{"cmd":"record","id":0}
{"cmd":"record","id":4294967296}
{"cmd":"secretDelete","provider":"bailian"}
{"cmd":"configureShortcuts","id":4294967296}
`
	serve(strings.NewReader(input), &out, capabilities{}, services{}.handle)
	dec := json.NewDecoder(&out)
	var ready event
	dec.Decode(&ready)
	for i := 0; i < 3; i++ {
		var e event
		if dec.Decode(&e) != nil || e["event"] != "error" {
			t.Fatal(e)
		}
	}
	var configured event
	if dec.Decode(&configured) != nil || configured["event"] != "configured" || configured["id"] != 4294967296.0 {
		t.Fatal(configured)
	}
}
