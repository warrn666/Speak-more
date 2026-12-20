//go:build windows && amd64

package main

import (
	"os"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

const (
	wmCommandReady = wmApp + 1
	wmTray         = wmApp + 2
	wmQuit         = 0x12
)

var postThreadMessage = user32.NewProc("PostThreadMessageW")

// 窗口、菜单和低级键盘钩子属于同一个消息线程。stdin、stdout 和录音不能阻塞钩子。
type desktop struct {
	tid, owner, overlay, hook uintptr
	keys                      *keyboard
	jobs                      chan func()
	events                    chan event
	bar                       bar
	timer                     uintptr
	tray                      tray
}

func (d *desktop) queueEvent(e event) {
	if e == nil {
		return
	}
	select {
	case d.events <- e:
	default: // Node 已经不读 stdout，不能在钩子里等它，也不能静默丢掉松开。
		os.Exit(1)
	}
}

// 服务和无桌面 CI 也可能成功创建隐藏窗口，但用户无法看到或操作它。
func interactive() bool {
	station, _, _ := user32.NewProc("GetProcessWindowStation").Call()
	var flags struct{ inherit, reserved, flags uint32 }
	var size uint32
	r, _, _ := user32.NewProc("GetUserObjectInformationW").Call(station, 1, uintptr(unsafe.Pointer(&flags)), unsafe.Sizeof(flags), uintptr(unsafe.Pointer(&size)))
	return r != 0 && flags.flags&1 != 0 // UOI_FLAGS / WSF_VISIBLE
}

func (d *desktop) initialize(caps *capabilities) {
	d.tid, _, _ = kernel32.NewProc("GetCurrentThreadId").Call()
	var m msg
	user32.NewProc("PeekMessageW").Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0, 0)
	d.keys = newKeyboard(keyStillDown)
	caps.Hotkeys = unavailable("unavailable")
	if !interactive() {
		caps.Selection = unavailable("no_display")
		caps.Paste = unavailable("no_display")
		caps.Bar = unavailable("no_display")
		caps.Tray = unavailable("no_system_tray")
		caps.Notifications = unavailable("no_notification_service")
		return
	}
	caps.Selection = probeSelection()
	instance, _, _ := procGetModuleHandleW.Call(0)
	name := utf16Ptr("SpeakMore.Helper")
	cursor, _, _ := user32.NewProc("LoadCursorW").Call(0, 32512)
	wc := wndClassEx{wndProc: syscall.NewCallback(d.windowProc), className: name, instance: instance, cursor: cursor}
	wc.size = uint32(unsafe.Sizeof(wc))
	atom, _, _ := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
	if atom != 0 {
		create := func(ex uintptr) uintptr {
			h, _, _ := procCreateWindowExW.Call(ex, atom, 0, 0x80000000, 0, 0, 0, 0, 0, 0, instance, 0)
			return h
		}
		d.owner = create(0x80) // 隐藏的工具窗口，供托盘和剪贴板使用
		// WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
		d.overlay = create(0x08080088)
	}
	caps.Bar = d.initBar()
	caps.Tray, caps.Notifications = d.tray.init(d.owner)
	caps.Paste = probePaste(d.owner)
	d.hook, _, _ = procSetWindowsHookExW.Call(whKeyboardLL, syscall.NewCallback(d.keyboardProc), instance, 0)
	if d.hook != 0 {
		caps.Hotkeys = available("global")
	}
}

func (d *desktop) runJob() {
	select {
	case job := <-d.jobs:
		job()
	default:
	}
}

func (d *desktop) windowProc(hwnd, code, w, l uintptr) uintptr {
	if code == wmCommandReady {
		d.runJob()
		return 0
	}
	if hwnd == d.overlay && hwnd != 0 {
		if v, ok := d.barMessage(code, w, l); ok {
			return v
		}
	}
	if hwnd == d.owner && hwnd != 0 && d.tray.message(code, l, d.queueEvent) {
		return 0
	}
	v, _, _ := procDefWindowProcW.Call(hwnd, code, w, l)
	return v
}

func (d *desktop) loop() {
	destroy := user32.NewProc("DestroyWindow")
	defer destroy.Call(d.owner)
	defer destroy.Call(d.overlay)
	defer d.tray.close()
	defer procUnhookWindowsHookEx.Call(d.hook)
	var m msg
	for {
		r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			return
		}
		if m.hwnd == 0 && m.message == wmCommandReady {
			d.runJob()
			continue
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
}

func (d *desktop) post(c command) {
	d.jobs <- func() {
		switch c.Cmd {
		case "bind":
			result := d.keys.bind(c.Bindings)
			if d.hook == 0 {
				labels := map[string]string{}
				rejected := []string{}
				for _, b := range c.Bindings {
					labels[b.ID] = ""
					rejected = append(rejected, b.ID)
				}
				result = event{"event": "bound", "bindings": labels, "rejected": rejected, "reason": "unavailable"}
			}
			d.queueEvent(result)
		case "bar", "level":
			d.showBar(c)
		case "tray", "notify":
			d.tray.update(c)
		}
	}
	var ok uintptr
	if d.owner != 0 {
		ok, _, _ = procPostMessageW.Call(d.owner, wmCommandReady, 0, 0)
	} else {
		ok, _, _ = postThreadMessage.Call(d.tid, wmCommandReady, 0, 0)
	}
	if ok == 0 {
		os.Exit(1)
	}
}

func main() {
	runtime.LockOSThread()
	var caps capabilities
	d := desktop{jobs: make(chan func(), 64), events: make(chan event, 64)}
	audio := newRecorder()
	caps.Recording = audio.probe()
	caps.Secrets = probeSecrets()
	d.initialize(&caps)
	caps.TargetWindow = probeTarget(d.owner)
	board := &clipboard{system: winClipboard{owner: d.owner}, after: func(delay time.Duration, f func()) { time.AfterFunc(delay, f) }}
	s := services{
		audio:    audio.command,
		copyText: board.copyText,
		authorize: func(name string) capability {
			switch name {
			case "recording":
				return audio.probe()
			case "paste":
				return probePaste(d.owner)
			}
			return unavailable("unsupported")
		},
	}
	if caps.TargetWindow.Available {
		s.target = &targetWindow{windows: winWindows{}}
	}
	if caps.Secrets.Available {
		s.secret = secret
	}
	if caps.Selection.Available {
		s.selection = selection
	}
	go func() {
		var once sync.Once
		s.desktop = func(c command, emit emitFunc) {
			once.Do(func() {
				go func() {
					for e := range d.events {
						emit(e)
					}
				}()
			})
			d.post(c)
		}
		serve(os.Stdin, os.Stdout, caps, s.handle)
		audio.close()
		board.restore(nil)
		postThreadMessage.Call(d.tid, wmQuit, 0, 0)
	}()
	d.loop()
}
