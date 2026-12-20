package main

import (
	"encoding/json"
	"time"
)

type menuItem struct {
	ID, Label, Group string
	Checked          bool
	Enabled          *bool
}

type button struct{ id, label string }
type bar struct {
	state, caption string
	buttons        []button
	level          float64
}

func (b *bar) visible() bool { return b.state != "" }
func (b *bar) update(c command) time.Duration {
	if c.Cmd == "level" {
		var value float64
		if b.state == "recording" && json.Unmarshal(c.Value, &value) == nil {
			b.level = min(1, max(0, value))
		}
		return 0
	}
	*b = bar{state: c.State}
	switch c.State {
	case "starting":
		b.caption = "正在开麦"
		b.buttons = []button{{"cancel", "取消"}}
	case "recording":
		b.caption = "正在录音"
		b.buttons = []button{{"cancel", "取消"}, {"confirm", "确认"}}
	case "finishing":
		b.caption = "正在整理"
	case "done":
		b.caption = c.Message
		if b.caption == "" {
			b.caption = "已写好"
		}
		return 0
	case "notice", "error":
		b.caption = c.Message
		if c.State == "notice" && c.Action != "" {
			b.buttons = []button{{c.Action, ""}}
		}
		return 4 * time.Second
	case "correction":
		b.caption = c.Misheard + " → " + c.Standard
		b.buttons = []button{{"add", "加入"}, {"record", "记录"}, {"ignore", "忽略"}}
		if c.TimeoutMS > 0 {
			return time.Duration(c.TimeoutMS) * time.Millisecond
		}
		return 5 * time.Second
	default:
		*b = bar{}
		return 0
	}
	if c.Message != "" {
		b.caption += "  ·  " + c.Message
	}
	return 0
}

func (b *bar) click(id string) event {
	for _, btn := range b.buttons {
		if id == btn.id {
			if b.state == "correction" || b.state == "notice" {
				*b = bar{}
			}
			return event{"event": "click", "id": id}
		}
	}
	return nil
}

func (b *bar) expire() event {
	correction := b.state == "correction"
	*b = bar{}
	if correction {
		return event{"event": "click", "id": "record", "timeout": true}
	}
	return nil
}
