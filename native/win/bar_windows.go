//go:build windows && amd64

package main

import (
	"math"
	"unsafe"
)

var (
	gdi          = systemDLL("gdi32.dll")
	deleteObject = gdi.NewProc("DeleteObject")
	selectObject = gdi.NewProc("SelectObject")
	createBrush  = gdi.NewProc("CreateSolidBrush")
	fillRect     = user32.NewProc("FillRect")
	drawText     = user32.NewProc("DrawTextW")
	setColor     = gdi.NewProc("SetTextColor")
	invalidate   = user32.NewProc("InvalidateRect")
	showWindow   = user32.NewProc("ShowWindow")
	killTimer    = user32.NewProc("KillTimer")
)

const (
	barWidth    = 416
	barHeight   = 56
	buttonWidth = 54
	surface     = 0x161616
	ink         = 0xf8f8f8
	muted       = 0x383838
)

type rect struct{ left, top, right, bottom int32 }
type paintStruct struct {
	dc              uintptr
	erase           int32
	area            rect
	restore, update int32
	reserved        [32]byte
}

func (d *desktop) initBar() capability {
	if d.overlay != 0 {
		ok, _, _ := user32.NewProc("SetLayeredWindowAttributes").Call(d.overlay, 0, 250, 2)
		if ok != 0 {
			region, _, _ := gdi.NewProc("CreateRoundRectRgn").Call(0, 0, barWidth+1, barHeight+1, barHeight, barHeight)
			if region != 0 {
				if ok, _, _ := user32.NewProc("SetWindowRgn").Call(d.overlay, region, 0); ok != 0 {
					return available("overlay")
				}
				deleteObject.Call(region)
			}
		}
		user32.NewProc("DestroyWindow").Call(d.overlay)
		d.overlay = 0
	}
	return unavailable("no_overlay")
}

func (d *desktop) positionBar() {
	foreground, _, _ := procGetForegroundWindow.Call()
	monitor, _, _ := user32.NewProc("MonitorFromWindow").Call(foreground, 2)
	var info struct {
		size         uint32
		bounds, work rect
		flags        uint32
	}
	info.size = uint32(unsafe.Sizeof(info))
	if ok, _, _ := user32.NewProc("GetMonitorInfoW").Call(monitor, uintptr(unsafe.Pointer(&info))); ok == 0 {
		user32.NewProc("SystemParametersInfoW").Call(0x30, 0, uintptr(unsafe.Pointer(&info.work)), 0)
	}
	x := (info.work.left + info.work.right - barWidth) / 2
	y := info.work.bottom - barHeight - 28
	// HWND_TOPMOST，SWP_NOACTIVATE | SWP_SHOWWINDOW
	user32.NewProc("SetWindowPos").Call(d.overlay, ^uintptr(0), uintptr(x), uintptr(y), barWidth, barHeight, 0x50)
}

func (d *desktop) showBar(c command) {
	if d.overlay == 0 {
		return
	}
	if c.Cmd == "level" {
		if d.bar.state != "recording" {
			return
		}
		d.bar.update(c)
	} else {
		visible := d.bar.visible()
		killTimer.Call(d.overlay, d.timer)
		d.timer++ // 旧计时器已经入队的 WM_TIMER 不能作用于下一对纠错
		timeout := d.bar.update(c)
		if !d.bar.visible() {
			showWindow.Call(d.overlay, 0)
			return
		}
		if !visible || c.State == "starting" {
			d.positionBar()
		}
		if timeout > 0 {
			user32.NewProc("SetTimer").Call(d.overlay, d.timer, uintptr(timeout.Milliseconds()), 0)
		}
	}
	invalidate.Call(d.overlay, 0, 0)
}

func (b *bar) buttonRect(i int) rect {
	if b.state == "notice" {
		return rect{0, 0, barWidth, barHeight}
	}
	x := int32(barWidth - 12 - buttonWidth*(len(b.buttons)-i))
	return rect{x, 10, x + buttonWidth - 4, barHeight - 10}
}

func (d *desktop) barMessage(code, w, l uintptr) (uintptr, bool) {
	switch code {
	case 0x21:
		return 3, true // WM_MOUSEACTIVATE → MA_NOACTIVATE
	case 0xf:
		d.paintBar()
	case 0x113: // WM_TIMER
		if w == d.timer {
			killTimer.Call(d.overlay, w)
			d.queueEvent(d.bar.expire())
			showWindow.Call(d.overlay, 0)
		}
	case wmLButtonUp:
		x, y := int32(int16(l)), int32(int16(l>>16))
		for i, button := range d.bar.buttons {
			r := d.bar.buttonRect(i)
			if x >= r.left && x < r.right && y >= r.top && y < r.bottom {
				d.queueEvent(d.bar.click(button.id))
				if !d.bar.visible() {
					killTimer.Call(d.overlay, d.timer)
					showWindow.Call(d.overlay, 0)
				}
				break
			}
		}
	default:
		return 0, false
	}
	return 0, true
}

func fill(dc uintptr, r rect, color uintptr) {
	brush, _, _ := createBrush.Call(color)
	fillRect.Call(dc, uintptr(unsafe.Pointer(&r)), brush)
	deleteObject.Call(brush)
}

func label(dc uintptr, r rect, text string, color uintptr) {
	setColor.Call(dc, color)
	// DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS
	drawText.Call(dc, uintptr(unsafe.Pointer(wide(text))), ^uintptr(0), uintptr(unsafe.Pointer(&r)), 0x8825)
}

func (d *desktop) paintBar() {
	var ps paintStruct
	target, _, _ := user32.NewProc("BeginPaint").Call(d.overlay, uintptr(unsafe.Pointer(&ps)))
	defer user32.NewProc("EndPaint").Call(d.overlay, uintptr(unsafe.Pointer(&ps)))
	dc, _, _ := gdi.NewProc("CreateCompatibleDC").Call(target)
	defer gdi.NewProc("DeleteDC").Call(dc)
	bitmap, _, _ := gdi.NewProc("CreateCompatibleBitmap").Call(target, barWidth, barHeight)
	defer deleteObject.Call(bitmap)
	old, _, _ := selectObject.Call(dc, bitmap)
	defer selectObject.Call(dc, old)
	font, _, _ := gdi.NewProc("CreateFontW").Call(^uintptr(14), 0, 0, 0, 500, 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(wide("Microsoft YaHei UI"))))
	defer deleteObject.Call(font)
	oldFont, _, _ := selectObject.Call(dc, font)
	defer selectObject.Call(dc, oldFont)
	gdi.NewProc("SetBkMode").Call(dc, 1)
	fill(dc, rect{0, 0, barWidth, barHeight}, surface)
	b := &d.bar
	caption := rect{16, 0, barWidth - 16, barHeight}
	for i, button := range b.buttons {
		if button.label == "" {
			continue
		}
		r := b.buttonRect(i)
		caption.right = min(caption.right, r.left-8)
		bg, fg := uintptr(muted), uintptr(ink)
		if button.id == "confirm" || button.id == "add" {
			bg, fg = fg, surface
		}
		fill(dc, r, bg)
		label(dc, r, button.label, fg)
	}
	if b.state == "recording" {
		for i := -5; i <= 5; i++ {
			h := int32(1 + 12*math.Sqrt(b.level)*(1-math.Abs(float64(i))/6))
			x := caption.right - 24 + int32(i*4)
			fill(dc, rect{x, 28 - h, x + 2, 28 + h}, ink)
		}
		caption.right -= 56
	}
	label(dc, caption, b.caption, ink)
	gdi.NewProc("BitBlt").Call(target, 0, 0, barWidth, barHeight, dc, 0, 0, 0x00cc0020)
}
