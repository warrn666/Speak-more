//go:build windows && amd64

package main

import (
	"strings"
	"syscall"
	"unsafe"
)

var (
	shell32           = systemDLL("shell32.dll")
	shellNotify       = shell32.NewProc("Shell_NotifyIconW")
	notificationState = shell32.NewProc("SHQueryUserNotificationState")
	createPopup       = user32.NewProc("CreatePopupMenu")
	destroyMenu       = user32.NewProc("DestroyMenu")
	appendMenu        = user32.NewProc("AppendMenuW")
)

const (
	nimAdd     = 0
	nimModify  = 1
	nimDelete  = 2
	nifMessage = 1
	nifIcon    = 2
	nifTip     = 4
	nifInfo    = 16
)

type notifyIconData struct {
	size                uint32
	owner               uintptr
	id, flags, callback uint32
	icon                uintptr
	tip                 [128]uint16
	state, mask         uint32
	info                [256]uint16
	version             uint32
	title               [64]uint16
	infoFlags           uint32
	guid                guid
	balloonIcon         uintptr
}

type tray struct {
	data           notifyIconData
	installed      bool
	taskbarCreated uintptr
	items          []menuItem
	action         string
}

func wide(text string) *uint16 { return utf16Ptr(strings.ReplaceAll(text, "\x00", "�")) }
func fillText(buf []uint16, text string) {
	units, _ := syscall.UTF16FromString(strings.ReplaceAll(text, "\x00", "�"))
	clear(buf)
	n := copy(buf[:len(buf)-1], units)
	if n > 0 && buf[n-1] >= 0xd800 && buf[n-1] <= 0xdbff {
		buf[n-1] = 0
	}
}

func (t *tray) send(op uintptr, flags uint32) bool {
	t.data.flags = flags
	r, _, _ := shellNotify.Call(op, uintptr(unsafe.Pointer(&t.data)))
	return r != 0
}

func (t *tray) init(owner uintptr) (capability, capability) {
	menu, notify := unavailable("no_system_tray"), unavailable("no_notification_service")
	if owner == 0 || shellNotify.Find() != nil {
		return menu, notify
	}
	t.taskbarCreated, _, _ = user32.NewProc("RegisterWindowMessageW").Call(uintptr(unsafe.Pointer(wide("TaskbarCreated"))))
	icon, _, _ := user32.NewProc("LoadIconW").Call(0, 32512)
	t.data = notifyIconData{size: uint32(unsafe.Sizeof(t.data)), owner: owner, id: 1, callback: wmTray, icon: icon}
	fillText(t.data.tip[:], "SpeakMore")
	t.installed = icon != 0 && t.send(nimAdd, nifMessage|nifIcon|nifTip)
	if !t.installed {
		return menu, notify
	}
	if m, _, _ := createPopup.Call(); m != 0 {
		destroyMenu.Call(m)
		menu = available("menu")
	}
	var state uint32
	if notificationState.Find() == nil {
		if hr, _, _ := notificationState.Call(uintptr(unsafe.Pointer(&state))); hr == 0 && state != 7 {
			notify = available("system")
		}
	}
	return menu, notify
}

func (t *tray) close() {
	if t.installed {
		t.send(nimDelete, 0)
	}
}

func (t *tray) update(c command) {
	if c.Cmd == "tray" {
		t.items = c.Items
		fillText(t.data.tip[:], c.Tooltip)
		if t.installed {
			t.send(nimModify, nifTip)
		}
	} else if t.installed {
		fillText(t.data.title[:], "SpeakMore")
		fillText(t.data.info[:], c.Message)
		t.data.infoFlags = 1
		if t.send(nimModify, nifInfo) {
			t.action = c.Action
		}
	}
}

func (t *tray) message(code, l uintptr, emit emitFunc) bool {
	if code == t.taskbarCreated && code != 0 {
		t.installed = t.send(nimAdd, nifMessage|nifIcon|nifTip)
		return true
	}
	if code != wmTray {
		return false
	}
	switch l {
	case wmLButtonUp, 0x205: // WM_RBUTTONUP
		t.popup(emit)
	case 0x405: // NIN_BALLOONUSERCLICK
		if t.action != "" {
			emit(event{"event": "click", "id": t.action})
		}
		t.action = ""
	case 0x403, 0x404: // NIN_BALLOONHIDE、NIN_BALLOONTIMEOUT
		t.action = ""
	}
	return true
}

type point struct{ x, y int32 }

func (t *tray) popup(emit emitFunc) {
	// TrackPopupMenu 会嵌套处理消息，因此按弹出时的整表解释这一次的选择。
	items := t.items
	menu, _, _ := createPopup.Call()
	if menu == 0 {
		return
	}
	defer destroyMenu.Call(menu)
	for i, item := range items {
		flags := uintptr(0)
		if item.Enabled != nil && !*item.Enabled {
			flags |= 1
		}
		if item.Group != "" && item.Checked {
			flags |= 8
		}
		label := strings.ReplaceAll(item.Label, "&", "&&")
		appendMenu.Call(menu, flags, uintptr(i+1), uintptr(unsafe.Pointer(wide(label))))
	}
	var pos point
	user32.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&pos)))
	user32.NewProc("SetForegroundWindow").Call(t.data.owner)
	// TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON
	index, _, _ := user32.NewProc("TrackPopupMenu").Call(menu, 0x182, uintptr(pos.x), uintptr(pos.y), 0, t.data.owner, 0)
	procPostMessageW.Call(t.data.owner, 0, 0, 0)
	if index > 0 && index <= uintptr(len(items)) {
		emit(event{"event": "click", "id": items[index-1].ID})
	}
}
