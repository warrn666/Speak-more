//go:build windows && amd64

package main

// 用到的 Win32 接口。只用标准库的 syscall 按名字取，不引第三方包。结构体照 WinUser.h 在 x64 上的布局。

import (
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")

	procSetWindowsHookExW      = user32.NewProc("SetWindowsHookExW")
	procUnhookWindowsHookEx    = user32.NewProc("UnhookWindowsHookEx")
	procCallNextHookEx         = user32.NewProc("CallNextHookEx")
	procGetMessageW            = user32.NewProc("GetMessageW")
	procTranslateMessage       = user32.NewProc("TranslateMessage")
	procDispatchMessageW       = user32.NewProc("DispatchMessageW")
	procPostMessageW           = user32.NewProc("PostMessageW")
	procRegisterClassExW       = user32.NewProc("RegisterClassExW")
	procCreateWindowExW        = user32.NewProc("CreateWindowExW")
	procDefWindowProcW         = user32.NewProc("DefWindowProcW")
	procSendInput              = user32.NewProc("SendInput")
	procGetAsyncKeyState       = user32.NewProc("GetAsyncKeyState")
	procOpenClipboard          = user32.NewProc("OpenClipboard")
	procCloseClipboard         = user32.NewProc("CloseClipboard")
	procEmptyClipboard         = user32.NewProc("EmptyClipboard")
	procSetClipboardData       = user32.NewProc("SetClipboardData")
	procGetForegroundWindow    = user32.NewProc("GetForegroundWindow")
	procGetWindowThreadProcess = user32.NewProc("GetWindowThreadProcessId")
	procMapVirtualKeyW         = user32.NewProc("MapVirtualKeyW")

	procGetModuleHandleW  = kernel32.NewProc("GetModuleHandleW")
	procGlobalAlloc       = kernel32.NewProc("GlobalAlloc")
	procGlobalFree        = kernel32.NewProc("GlobalFree")
	procGlobalLock        = kernel32.NewProc("GlobalLock")
	procGlobalUnlock      = kernel32.NewProc("GlobalUnlock")
	procOpenProcess       = kernel32.NewProc("OpenProcess")
	procCloseHandle       = kernel32.NewProc("CloseHandle")
	procGetCurrentProcess = kernel32.NewProc("GetCurrentProcess")

	procOpenProcessToken    = advapi32.NewProc("OpenProcessToken")
	procGetTokenInformation = advapi32.NewProc("GetTokenInformation")
)

const (
	whKeyboardLL = 13

	wmKeyDown    = 0x0100
	wmKeyUp      = 0x0101
	wmSysKeyDown = 0x0104
	wmSysKeyUp   = 0x0105
	wmLButtonUp  = 0x0202
	wmApp        = 0x8000

	mapvkVKToVSCEx = 4

	llkhfExtended = 0x01 // KBDLLHOOKSTRUCT.flags：扫描码带 0xE0 前缀的键

	inputKeyboard  = 1
	keyEventFKeyUp = 0x0002

	cfUnicodeText = 13
	gmemMoveable  = 0x0002

	processQueryLimitedInformation = 0x1000
	tokenQuery                     = 0x0008
	tokenElevationClass            = 20
)

// 我们自己模拟的按键带着这个记号（dwExtraInfo），钩子据此认出来、原样放行。只认自己的：
// 别的工具（PowerToys 改键、AutoHotkey）模拟的键也带"模拟"标志，那些是用户要的，照常算
const ourMark = 0x53504B48 // "SPKH"

type kbdLLHookStruct struct {
	vkCode    uint32
	scanCode  uint32
	flags     uint32
	time      uint32
	extraInfo uintptr
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	x, y    int32
	private uint32
}

type wndClassEx struct {
	size       uint32
	style      uint32
	wndProc    uintptr
	clsExtra   int32
	wndExtra   int32
	instance   uintptr
	icon       uintptr
	cursor     uintptr
	background uintptr
	menuName   *uint16
	className  *uint16
	iconSm     uintptr
}

// INPUT 里的键盘那一种。联合体按最大的 MOUSEINPUT 算，整个结构 40 字节
type keyboardInput struct {
	kind  uint32
	_     uint32
	vk    uint16
	scan  uint16
	flags uint32
	time  uint32
	_     uint32
	extra uintptr
	_     [8]byte
}

func init() {
	if size := unsafe.Sizeof(keyboardInput{}); size != 40 {
		panic("keyboardInput 不是 40 字节，SendInput 会拒绝")
	}
}

// 按顺序模拟这几下按键（down 为 true 是按下）
func sendKeys(keys []uint16, downs []bool) bool {
	inputs := make([]keyboardInput, len(keys))
	for i, vk := range keys {
		inputs[i] = keyboardInput{kind: inputKeyboard, vk: vk, extra: ourMark}
		if !downs[i] {
			inputs[i].flags = keyEventFKeyUp
		}
	}
	sent, _, _ := procSendInput.Call(uintptr(len(inputs)), uintptr(unsafe.Pointer(&inputs[0])), unsafe.Sizeof(inputs[0]))
	return int(sent) == len(inputs)
}

func utf16Ptr(text string) *uint16 {
	p, err := syscall.UTF16PtrFromString(text)
	if err != nil {
		// 只有我们自己写死的名字会走这里，里面没有 NUL
		panic(err)
	}
	return p
}

// 进程是不是以管理员身份（提升过的令牌）在跑。打不开它的令牌也当成是：比我们权限高的进程才会这样，
// 系统同样不让模拟的按键进去
func processElevated(process uintptr) bool {
	var token uintptr
	if ok, _, _ := procOpenProcessToken.Call(process, tokenQuery, uintptr(unsafe.Pointer(&token))); ok == 0 {
		return true
	}
	defer procCloseHandle.Call(token)
	var elevated, returned uint32
	ok, _, _ := procGetTokenInformation.Call(token, tokenElevationClass, uintptr(unsafe.Pointer(&elevated)),
		unsafe.Sizeof(elevated), uintptr(unsafe.Pointer(&returned)))
	return ok == 0 || elevated != 0
}

// 前台窗口是不是以管理员身份运行、而我们不是：这时模拟的 Ctrl+V 会被系统悄悄拦下（UIPI）
func foregroundBlocksInput() bool {
	window, _, _ := procGetForegroundWindow.Call()
	if window == 0 {
		return true
	}
	self, _, _ := procGetCurrentProcess.Call()
	if processElevated(self) {
		return false
	}
	var pid uint32
	procGetWindowThreadProcess.Call(window, uintptr(unsafe.Pointer(&pid)))
	if pid == 0 {
		return true
	}
	process, _, _ := procOpenProcess.Call(processQueryLimitedInformation, 0, uintptr(pid))
	if process == 0 {
		return true
	}
	defer procCloseHandle.Call(process)
	return processElevated(process)
}

// 只从系统目录加载可能不在 KnownDLLs 中的库。
func systemDLL(name string) *syscall.LazyDLL {
	var dir [syscall.MAX_PATH]uint16
	n, _, _ := kernel32.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&dir[0])), uintptr(len(dir)))
	if n == 0 || n >= uintptr(len(dir)) {
		panic("无法读取系统目录")
	}
	return syscall.NewLazyDLL(syscall.UTF16ToString(dir[:]) + `\` + name)
}
