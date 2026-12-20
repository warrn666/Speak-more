package main

import (
	"bufio"
	"encoding/json"
	"io"
	"sync"
)

type event map[string]any
type emitFunc func(event)

type capability struct {
	Available bool   `json:"available"`
	Level     string `json:"level"`
	Reason    string `json:"reason,omitempty"`
}

func available(level string) capability    { return capability{Available: true, Level: level} }
func unavailable(reason string) capability { return capability{Level: "none", Reason: reason} }

type capabilities struct {
	Hotkeys       capability `json:"hotkeys"`
	Paste         capability `json:"paste"`
	Selection     capability `json:"selection"`
	Recording     capability `json:"recording"`
	Bar           capability `json:"bar"`
	Tray          capability `json:"tray"`
	Secrets       capability `json:"secrets"`
	Notifications capability `json:"notifications"`
	TargetWindow  capability `json:"targetWindow"`
}

type command struct {
	State, Message, Action, Misheard, Standard, Tooltip string
	TimeoutMS                                           int
	Items                                               []menuItem
	Text, Mode, Name, Provider                          string
	Value                                               json.RawMessage
	Target                                              json.RawMessage
	Bindings                                            []bindingRequest
	Cmd                                                 string
	ID                                                  int64
}

// 每条命令独立解码，坏行不影响后面的请求，也不把原文写入诊断。
func serve(in io.Reader, out io.Writer, caps capabilities, handle func(command, emitFunc)) {
	var mu sync.Mutex
	enc := json.NewEncoder(out)
	emit := func(e event) {
		mu.Lock()
		defer mu.Unlock()
		enc.Encode(e)
	}
	emit(event{"event": "ready", "version": 1, "capabilities": caps})
	lines := bufio.NewReader(in)
	for {
		line, err := lines.ReadBytes('\n')
		if err != nil {
			return
		}
		var c command
		if json.Unmarshal(line, &c) != nil {
			continue
		}
		switch c.Cmd {
		case "bind", "tray", "notify", "bar", "level":
		default:
			audio := c.Cmd == "record" || c.Cmd == "stop" || c.Cmd == "cancel"
			if c.ID <= 0 || (audio && c.ID > 0xffffffff) {
				emit(event{"event": "error", "message": "无效请求"})
				continue
			}
		}
		switch c.Cmd {
		case "configureShortcuts":
			emit(event{"event": "configured", "id": c.ID, "ok": false, "reason": "unsupported"})
		default:
			handle(c, emit)
		}
	}
}

// 可独立降级的系统接口。耗时的 UI Automation 和录音各自在独立线程或协程处理。
type services struct {
	target    *targetWindow
	copyText  copyFunc
	selection func() (string, bool)
	secret    func(command) (*string, bool)
	authorize func(string) capability
	audio     func(command, emitFunc)
	desktop   func(command, emitFunc)
}

func (s services) handle(c command, emit emitFunc) {
	reply := func(name string, ok bool, reason string) event {
		e := event{"event": name, "id": c.ID, "ok": ok}
		if !ok {
			e["reason"] = reason
		}
		return e
	}
	switch c.Cmd {
	case "captureTarget":
		token := s.target.capture()
		if token == "" {
			emit(event{"event": "targetCaptured", "id": c.ID, "target": nil, "reason": "failed"})
		} else {
			emit(event{"event": "targetCaptured", "id": c.ID, "target": token})
		}
	case "pasteTarget":
		reason, focusRestored := s.target.write(c, s.copyText)
		result := reply("targetPasted", reason == "", reason)
		result["focusRestored"] = focusRestored
		emit(result)
	case "paste":
		ok := c.Mode == "shortcut" && c.Text != "" && s.copyText != nil && s.copyText(c.Text, true, nil)
		emit(reply("pasted", ok, "unsupported"))
	case "clipboard":
		emit(reply("copied", c.Text != "" && s.copyText != nil && s.copyText(c.Text, false, nil), "unavailable"))
	case "selection":
		read := func() {
			e := event{"event": "selection", "id": c.ID, "text": "", "via": nil}
			var text string
			var ok bool
			if s.selection != nil {
				text, ok = s.selection()
			}
			switch {
			case !ok:
				e["reason"] = "unavailable"
			case text == "":
				e["reason"] = "none"
			default:
				e["text"], e["via"] = text, "direct"
			}
			emit(e)
		}
		if s.selection != nil {
			go read()
		} else {
			read()
		}
	case "secretSet", "secretGet", "secretDelete":
		var value *string
		var ok bool
		if s.secret != nil {
			value, ok = s.secret(c)
		}
		e := reply("secret", ok, "unavailable")
		if ok && c.Cmd == "secretGet" {
			e["value"] = value
		}
		emit(e)
	case "authorize":
		cap := unavailable("unavailable")
		if s.authorize != nil {
			cap = s.authorize(c.Name)
		}
		emit(event{"event": "authorized", "id": c.ID, "capability": cap})
	case "record", "stop", "cancel":
		if s.audio != nil {
			s.audio(c, emit)
		} else if c.Cmd == "record" {
			emit(recordingError(c.ID))
		}
	case "bind", "tray", "notify", "bar", "level":
		if s.desktop != nil {
			s.desktop(c, emit)
		}
	}
}

func recordingError(id int64) event {
	return event{"event": "recordingError", "id": id, "message": "麦克风已断开或没有数据"}
}
