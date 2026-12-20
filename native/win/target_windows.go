//go:build windows && amd64

package main

import (
	"os"
	"runtime"
	"time"
	"unsafe"
)

var (
	setForeground = user32.NewProc("SetForegroundWindow")
	attachInput   = user32.NewProc("AttachThreadInput")
	isIconic      = user32.NewProc("IsIconic")
	showAsync     = user32.NewProc("ShowWindowAsync")
	peekMessage   = user32.NewProc("PeekMessageW")
	currentThread = kernel32.NewProc("GetCurrentThreadId")
)

type winWindows struct{}

func probeTarget(owner uintptr) capability {
	if owner == 0 || setForeground.Find() != nil || attachInput.Find() != nil || isIconic.Find() != nil || showAsync.Find() != nil || !shortcutSupported() {
		return unavailable("unsupported")
	}
	return available("win32")
}

// HWND 可能被回收，记窗、激活和发送按键时都校验所属进程与线程。
func identify(handle uintptr) windowID {
	if handle == 0 {
		return windowID{}
	}
	var pid uint32
	thread, _, _ := procGetWindowThreadProcess.Call(handle, uintptr(unsafe.Pointer(&pid)))
	if thread == 0 || pid == 0 || pid == uint32(os.Getpid()) {
		return windowID{}
	}
	return windowID{handle: handle, pid: pid, thread: uint32(thread)}
}

func (winWindows) foreground() windowID {
	handle, _, _ := procGetForegroundWindow.Call()
	return identify(handle)
}

func (winWindows) matches(w windowID) bool { return w.handle != 0 && identify(w.handle) == w }
func (winWindows) isMinimized(w windowID) bool {
	iconic, _, _ := isIconic.Call(w.handle)
	return iconic != 0
}

func waitWindow(confirmed func() bool) {
	limit := time.Now().Add(200 * time.Millisecond)
	for !confirmed() && time.Now().Before(limit) {
		time.Sleep(10 * time.Millisecond)
	}
}

func (w winWindows) minimize(id windowID) {
	if !w.matches(id) || w.isMinimized(id) {
		return
	}
	showAsync.Call(id.handle, 7) // SW_SHOWMINNOACTIVE
	waitWindow(func() bool { return w.isMinimized(id) })
}

func (w winWindows) activate(id windowID) {
	if !w.matches(id) || w.foreground() == id {
		return
	}
	if w.isMinimized(id) {
		showAsync.Call(id.handle, 9) // SW_RESTORE
		waitWindow(func() bool { return !w.isMinimized(id) })
		if !w.matches(id) || w.isMinimized(id) || w.foreground() == id {
			return
		}
	}
	// 先走普通激活。系统拒绝时，短暂连接前台线程的输入队列再试一次。
	// SetForegroundWindow 返回成功也可能尚未切完，最终以实际前台为准。
	if ok, _, _ := setForeground.Call(id.handle); ok == 0 {
		w.activateAttached(id)
	}
	waitWindow(func() bool { return w.foreground() == id })
}

func (w winWindows) activateAttached(id windowID) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	var m msg
	peekMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0, 0)
	tid, _, _ := currentThread.Call()
	from := w.foreground()
	if from.handle == 0 || from == id || uintptr(from.thread) == tid {
		return
	}
	if ok, _, _ := attachInput.Call(tid, uintptr(from.thread), 1); ok == 0 {
		return
	}
	defer attachInput.Call(tid, uintptr(from.thread), 0)
	if w.matches(id) && w.foreground() == from {
		setForeground.Call(id.handle)
	}
}

// SendInput 只保证按键进入输入流。给接收方留出处理时间，再用 WM_NULL
// 检查窗口仍有响应且前台未变。不能据此回读或保证应用确实插入了文字。
func (w winWindows) waitForInput(id windowID) bool {
	time.Sleep(100 * time.Millisecond)
	if w.foreground() != id {
		return false
	}
	var result uintptr
	// SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT
	ok, _, _ := user32.NewProc("SendMessageTimeoutW").Call(id.handle, 0, 0, 0, 0x23, 200, uintptr(unsafe.Pointer(&result)))
	return ok != 0 && w.foreground() == id
}
