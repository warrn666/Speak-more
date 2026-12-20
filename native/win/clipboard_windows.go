//go:build windows && amd64

package main

import (
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

var moveMemory = systemDLL("ntdll.dll").NewProc("RtlMoveMemory")

func openClipboard(owner uintptr) bool {
	if owner == 0 {
		return false
	}
	for i := 0; i < 10; i++ {
		if ok, _, _ := procOpenClipboard.Call(owner); ok != 0 {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
	return false
}

func probePaste(owner uintptr) capability {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if !openClipboard(owner) {
		return unavailable("no_clipboard")
	}
	procCloseClipboard.Call()
	if !shortcutSupported() {
		return available("clipboard")
	}
	return available("shortcut")
}

type winClipboard struct{ owner uintptr }

// 剪贴板必须由同一线程打开和关闭，不能让协程在调用之间换线程。
func (w winClipboard) open() bool {
	runtime.LockOSThread()
	if openClipboard(w.owner) {
		return true
	}
	runtime.UnlockOSThread()
	return false
}
func (winClipboard) close() {
	procCloseClipboard.Call()
	runtime.UnlockOSThread()
}
func (winClipboard) sequence() uint32 {
	seq, _, _ := getSequence.Call()
	return uint32(seq)
}
func (w winClipboard) owned() bool {
	owner, _, _ := getOwner.Call()
	return owner == w.owner
}

func (winClipboard) canPaste() bool {
	if !shortcutSupported() || foregroundBlocksInput() {
		return false
	}
	for vk := range modifierVKs {
		if keyStillDown(0, heldKey{vk: vk}) {
			return false
		}
	}
	return true
}

func (winClipboard) sendPaste() bool {
	return sendKeys([]uint16{vkControl, vkV, vkV, vkControl}, []bool{true, true, false, false})
}

func (winClipboard) putText(text string) bool {
	units, err := syscall.UTF16FromString(text)
	if err != nil {
		return false
	}
	size := uintptr(len(units) * 2)
	h, _, _ := procGlobalAlloc.Call(gmemMoveable, size)
	if h == 0 {
		return false
	}
	p, _, _ := procGlobalLock.Call(h)
	if p != 0 {
		moveMemory.Call(p, uintptr(unsafe.Pointer(&units[0])), size)
		procGlobalUnlock.Call(h)
		if ok, _, _ := procEmptyClipboard.Call(); ok != 0 {
			if ok, _, _ := procSetClipboardData.Call(cfUnicodeText, h); ok != 0 {
				return true
			} // 内存归系统
		}
	}
	procGlobalFree.Call(h)
	return false
}

var (
	getSequence   = user32.NewProc("GetClipboardSequenceNumber")
	getOwner      = user32.NewProc("GetClipboardOwner")
	enumFormats   = user32.NewProc("EnumClipboardFormats")
	getData       = user32.NewProc("GetClipboardData")
	duplicateData = ole32.NewProc("OleDuplicateData")
	releaseMedium = ole32.NewProc("ReleaseStgMedium")
	copyEnhanced  = gdi.NewProc("CopyEnhMetaFileW")
)

func shortcutSupported() bool {
	return procSendInput.Find() == nil && getSequence.Find() == nil && getOwner.Find() == nil && duplicateData.Find() == nil && releaseMedium.Find() == nil
}

// STGMEDIUM 记录副本的类型。成功交回系统的句柄不再释放，剩余副本由
// ReleaseStgMedium 按各自类型释放，包括位图、调色板和元文件。
type medium struct {
	kind                   uint32
	handle, releaseUnknown uintptr
}
type clipboardFormat struct {
	format uintptr
	data   medium
}
type winSnapshot []clipboardFormat

func duplicateFormat(format, source uintptr) medium {
	const (
		global   = 1  // TYMED_HGLOBAL
		graphic  = 16 // TYMED_GDI
		metafile = 32 // TYMED_MFPICT
		enhanced = 64 // TYMED_ENHMF
	)
	kind := uint32(global)
	// CF_DSP* 的存储类型与对应的普通格式相同。
	switch format {
	case 2, 0x82:
		format = 2
		kind = graphic // CF_BITMAP
	case 9:
		kind = graphic // CF_PALETTE
	case 3, 0x83:
		format = 3
		kind = metafile // CF_METAFILEPICT
	case 14, 0x8e: // CF_ENHMETAFILE
		h, _, _ := copyEnhanced.Call(source, 0)
		return medium{kind: enhanced, handle: h}
	}
	h, _, _ := duplicateData.Call(source, format, gmemMoveable)
	return medium{kind: kind, handle: h}
}

func (winClipboard) save() clipboardSnapshot {
	var saved winSnapshot
	for format, _, _ := enumFormats.Call(0); format != 0; format, _, _ = enumFormats.Call(format) {
		// CF_OWNERDISPLAY 依赖原窗口处理绘制消息，不能转移所有权。
		if format == 0x80 {
			continue
		}
		source, _, _ := getData.Call(format)
		if source == 0 {
			continue
		}
		data := duplicateFormat(format, source)
		if data.handle == 0 {
			// 无法保留已读到的内容，不清空原剪贴板。
			saved.release()
			return nil
		}
		saved = append(saved, clipboardFormat{format: format, data: data})
	}
	return saved
}

func (s winSnapshot) restore() {
	if ok, _, _ := procEmptyClipboard.Call(); ok == 0 {
		return
	}
	for i := range s {
		item := &s[i]
		if ok, _, _ := procSetClipboardData.Call(item.format, item.data.handle); ok != 0 {
			item.data.handle = 0
		}
	}
}
func (s winSnapshot) release() {
	for i := range s {
		if s[i].data.handle != 0 {
			releaseMedium.Call(uintptr(unsafe.Pointer(&s[i].data)))
		}
	}
}
