//go:build windows && amd64

package main

import "unsafe"

// 系统说这个键还按着没有（matcher 核对按住的普通键时问）。钩子回调发生在系统更新键的状态之前，
// 查不准正触发回调的这个键；matcher 只拿它查早先按下的别的键。vk 为 0 的键查不了，当它还按着，只靠 10 秒清
func keyStillDown(_ keyID, key heldKey) bool {
	if key.vk == 0 {
		return true
	}
	state, _, _ := procGetAsyncKeyState.Call(uintptr(key.vk))
	return state&0x8000 != 0
}

// 只带了 vk、扫描码是 0 的模拟按键：照 vk 查一个扫描码（MAPVK_VK_TO_VSC_EX 的高字节是 0xE0、0xE1 时是扩展键）
func scanOfVK(vk uint32) (uint32, bool) {
	code, _, _ := procMapVirtualKeyW.Call(uintptr(vk), mapvkVKToVSCEx)
	prefix := code >> 8 & 0xFF
	return uint32(code) & 0xFF, prefix == 0xE0 || prefix == 0xE1
}

func (d *desktop) keyboardProc(code int32, wParam uintptr, info *kbdLLHookStruct) uintptr {
	if code >= 0 {

		down := wParam == wmKeyDown || wParam == wmSysKeyDown
		if down || wParam == wmKeyUp || wParam == wmSysKeyUp {
			in := normalize(keyInput{vk: info.vkCode, scan: info.scanCode, extended: info.flags&llkhfExtended != 0,
				down: down, ours: info.extraInfo == ourMark, time: info.time}, scanOfVK)
			result := d.keys.press(in)
			for _, e := range result.events {
				d.queueEvent(e)
			}
			if result.mask {
				// 就在回调里插（AutoHotkey、handy-keys 也是）。在 Alt、Win 自己按下的回调里插，效果和插在它前面一样（记事本实测），
				// 所以匹配器不在那一下要掩码（见 matcher.settleMask）。交回消息循环再插的话，消息循环先处理的是钩子回调，
				// 快速点按时松开可能抢在掩码前面
				sendKeys([]uint16{vkMask, vkMask}, []bool{true, false})
			}
			if result.swallow {
				return 1
			}
		}
	}
	next, _, _ := procCallNextHookEx.Call(0, uintptr(code), wParam, uintptr(unsafe.Pointer(info)))
	return next
}
