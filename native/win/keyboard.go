package main

type bindingRequest struct{ ID string }

type keyboard struct {
	matcher *matcher
	pending *uint32
}

func newKeyboard(stillDown func(keyID, heldKey) bool) *keyboard {
	return &keyboard{matcher: newMatcher(stillDown)}
}

// preferred_trigger 是 portal 的建议键，Win+H 已由 Windows 听写占用。
func (k *keyboard) bind(requests []bindingRequest) event {
	labels := map[string]string{}
	rejected := []string{}
	var bindings []binding
	for _, r := range requests {
		b := binding{ID: r.ID, Mods: []uint32{vkRMenu}}
		switch r.ID {
		case "dictate":
			labels[r.ID] = "右 Alt"
		case "correct":
			labels[r.ID] = "右 Alt+空格"
			b.HasKey, b.Key = true, 0x39
		case "cancel", "switchScene":
			labels[r.ID] = ""
			continue
		default:
			rejected = append(rejected, r.ID)
			continue
		}
		bindings = append(bindings, b)
	}
	k.pending = nil
	k.matcher.bind(bindings)
	return event{"event": "bound", "bindings": labels, "configurable": false, "rejected": rejected}
}

// v1 的第二次按下会立即停止录音。等右 Alt 单独松开再交付这一对事件，
// 保留原始时间给 Node 判断长按。组合键打断时撤掉候选，不提前开麦或停录。
func (k *keyboard) press(in keyInput) outcome {
	result := k.matcher.onKey(in)
	events := result.events
	result.events = nil
	for _, e := range events {
		if e["event"] == "interrupted" {
			k.pending = nil
			continue
		}
		action := e["id"]
		msg := event{"event": "binding", "action": action, "down": e["down"], "timestamp": in.time}
		if action == "dictate" {
			if e["down"] == true {
				k.pending = &in.time
				continue
			}
			if k.pending == nil {
				continue
			}
			start := *k.pending
			msg["timestamp"] = uint64(start) + uint64(in.time-start)
			result.events = append(result.events, event{"event": "binding", "action": action, "down": true, "timestamp": start})
			k.pending = nil
		}
		result.events = append(result.events, msg)
	}
	return result
}
