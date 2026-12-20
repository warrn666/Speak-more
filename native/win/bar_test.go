package main

import (
	"bytes"
	"strings"
	"testing"
	"time"
)

func TestBarCommands(t *testing.T) {
	input := `{"cmd":"bar","state":"recording","message":"会议"}
{"cmd":"level","value":1.5}
{"cmd":"bar","state":"finishing","message":"会议"}
{"cmd":"bar","state":"done"}
{"cmd":"bar","state":"correction","misheard":"开文","standard":"KWin"}
{"cmd":"bar","state":"notice","message":"请重试","action":"configureShortcuts"}
{"cmd":"bar","state":"idle"}
`
	var b bar
	step := 0
	s := services{desktop: func(c command, emit emitFunc) {
		timeout := b.update(c)
		step++
		switch step {
		case 1:
			if b.caption != "正在录音  ·  会议" || b.click("confirm") == nil || b.click("cancel") == nil {
				t.Fatal(b)
			}
		case 2:
			if b.level != 1 {
				t.Fatal(b)
			}
		case 3:
			if b.caption != "正在整理  ·  会议" || b.click("confirm") != nil || b.level != 0 {
				t.Fatal(b)
			}
		case 4:
			if b.caption != "已写好" {
				t.Fatal(b)
			}
		case 5:
			if timeout != 5*time.Second || b.caption != "开文 → KWin" {
				t.Fatal(b)
			}
			e := b.expire()
			if e["timeout"] != true || e["id"] != "record" || b.click("add") != nil || b.expire() != nil {
				t.Fatal(e)
			}
		case 6:
			if timeout != 4*time.Second || b.click("configureShortcuts")["id"] != "configureShortcuts" || b.click("configureShortcuts") != nil {
				t.Fatal(b)
			}
		case 7:
			if b.visible() {
				t.Fatal(b)
			}
		}
	}}
	serve(strings.NewReader(input), &bytes.Buffer{}, capabilities{}, s.handle)
	if step != 7 {
		t.Fatal(step)
	}
}
