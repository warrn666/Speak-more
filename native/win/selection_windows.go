//go:build windows && amd64

package main

// 沿用上游 176d619 的 UI Automation TextPattern 路径。只读选区，不模拟复制。
// COM 接口的 vtable 下标见 UIAutomationClient.h，前三项为 IUnknown。
import (
	"runtime"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

var (
	ole32      = systemDLL("ole32.dll")
	oleaut32   = systemDLL("oleaut32.dll")
	coInit     = ole32.NewProc("CoInitializeEx")
	coCreate   = ole32.NewProc("CoCreateInstance")
	coUninit   = ole32.NewProc("CoUninitialize")
	stringLen  = oleaut32.NewProc("SysStringLen")
	freeString = oleaut32.NewProc("SysFreeString")
)

type guid struct {
	data1 uint32
	data2 uint16
	data3 uint16
	data4 [8]byte
}

// 照 uiautomationclient.h 的 DEFINE_GUID
var (
	clsidCUIAutomation          = guid{0xff48dba4, 0x60ef, 0x4201, [8]byte{0xaa, 0x87, 0x54, 0x10, 0x3e, 0xef, 0x59, 0x4e}}
	iidIUIAutomation            = guid{0x30cbe57d, 0xd9d0, 0x452a, [8]byte{0xab, 0x13, 0x7a, 0xc5, 0xac, 0x48, 0x25, 0xee}}
	iidIUIAutomationTextPattern = guid{0x32eba289, 0x3583, 0x42c9, [8]byte{0x9c, 0x59, 0x3b, 0x6d, 0x9a, 0x1e, 0x9b, 0x6a}}
)

type comObject struct{ table *[16]uintptr }

func (o *comObject) release() { syscall.SyscallN(o.table[2], uintptr(unsafe.Pointer(o))) }

func (o *comObject) object(method int) *comObject {
	var result *comObject
	hr, _, _ := syscall.SyscallN(o.table[method], uintptr(unsafe.Pointer(o)), uintptr(unsafe.Pointer(&result)))
	if int32(hr) < 0 {
		return nil
	}
	return result
}

func readSelection(automation *comObject) (string, bool) {
	current := automation.object(8) // GetFocusedElement
	if current == nil {
		return "", true
	}
	walker := automation.object(14) // get_ControlViewWalker
	if walker != nil {
		defer walker.release()
	}
	for hop := 0; hop <= 4; hop++ {
		var pattern *comObject
		// GetCurrentPatternAs(UIA_TextPatternId)
		hr, _, _ := syscall.SyscallN(current.table[14], uintptr(unsafe.Pointer(current)), 10014, uintptr(unsafe.Pointer(&iidIUIAutomationTextPattern)), uintptr(unsafe.Pointer(&pattern)))
		if int32(hr) >= 0 && pattern != nil {
			current.release()
			defer pattern.release()
			return selectedText(pattern)
		}
		if walker == nil || hop == 4 {
			current.release()
			break
		}
		var parent *comObject
		hr, _, _ = syscall.SyscallN(walker.table[3], uintptr(unsafe.Pointer(walker)), uintptr(unsafe.Pointer(current)), uintptr(unsafe.Pointer(&parent)))
		current.release()
		if int32(hr) < 0 || parent == nil {
			break
		}
		current = parent
	}
	return "", true
}

func selectedText(pattern *comObject) (string, bool) {
	ranges := pattern.object(5) // GetSelection
	if ranges == nil {
		return "", true
	}
	defer ranges.release()
	var length int32
	hr, _, _ := syscall.SyscallN(ranges.table[3], uintptr(unsafe.Pointer(ranges)), uintptr(unsafe.Pointer(&length)))
	if int32(hr) < 0 {
		return "", false
	}
	if length == 0 {
		return "", true
	}
	var item *comObject
	hr, _, _ = syscall.SyscallN(ranges.table[4], uintptr(unsafe.Pointer(ranges)), 0, uintptr(unsafe.Pointer(&item)))
	if int32(hr) < 0 || item == nil {
		return "", false
	}
	defer item.release()
	var bstr *uint16
	hr, _, _ = syscall.SyscallN(item.table[12], uintptr(unsafe.Pointer(item)), 65536, uintptr(unsafe.Pointer(&bstr))) // GetText
	if int32(hr) < 0 {
		return "", false
	}
	if bstr == nil {
		return "", true
	}
	defer freeString.Call(uintptr(unsafe.Pointer(bstr)))
	n, _, _ := stringLen.Call(uintptr(unsafe.Pointer(bstr)))
	return string(utf16.Decode(unsafe.Slice(bstr, n))), true
}

// UIA 可能等待前台应用。限制同时挂起的调用数，并在 Node 的 3.5 秒期限前回执。
var uiaSlots = make(chan struct{}, 2)

func withAutomation(probe bool) (string, bool) {
	select {
	case uiaSlots <- struct{}{}:
	default:
		return "", false
	}
	type result struct {
		text string
		ok   bool
	}
	done := make(chan result, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer func() { <-uiaSlots }()
		var r result
		defer func() { done <- r }()
		hr, _, _ := coInit.Call(0, 0)
		if int32(hr) < 0 {
			return
		}
		defer coUninit.Call()
		var uia *comObject
		hr, _, _ = coCreate.Call(uintptr(unsafe.Pointer(&clsidCUIAutomation)), 0, 1, uintptr(unsafe.Pointer(&iidIUIAutomation)), uintptr(unsafe.Pointer(&uia)))
		if int32(hr) < 0 || uia == nil {
			return
		}
		defer uia.release()
		r.ok = true
		if !probe {
			r.text, r.ok = readSelection(uia)
		}
	}()
	select {
	case answer := <-done:
		return answer.text, answer.ok
	case <-time.After(3 * time.Second):
		return "", false
	}
}
func probeSelection() capability {
	if _, ok := withAutomation(true); ok {
		return available("direct")
	}
	return unavailable("no_uia")
}
func selection() (string, bool) { return withAutomation(false) }
