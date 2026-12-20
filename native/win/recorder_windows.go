//go:build windows && amd64

package main

import (
	"os"
	"runtime"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

var (
	winmm         = systemDLL("winmm.dll")
	waveOpen      = winmm.NewProc("waveInOpen")
	waveClose     = winmm.NewProc("waveInClose")
	wavePrepare   = winmm.NewProc("waveInPrepareHeader")
	waveUnprepare = winmm.NewProc("waveInUnprepareHeader")
	waveAdd       = winmm.NewProc("waveInAddBuffer")
	waveStart     = winmm.NewProc("waveInStart")
	waveReset     = winmm.NewProc("waveInReset")
)

// syscall.StartupInfo 没有导出 cbReserved2 和 lpReserved2。
type startupInfo struct {
	cb                    uint32
	_                     [62]byte
	size                  uint16
	table                 *byte
	stdIn, stdOut, stdErr uintptr
}

func pcmPipe() *os.File {
	var si startupInfo
	kernel32.NewProc("GetStartupInfoW").Call(uintptr(unsafe.Pointer(&si)))
	if si.table == nil {
		return nil
	}
	h := pcmHandle(unsafe.Slice(si.table, si.size))
	if h == 0 {
		return nil
	}
	if kind, err := syscall.GetFileType(syscall.Handle(h)); err != nil || kind != syscall.FILE_TYPE_PIPE {
		return nil
	}
	return os.NewFile(h, "pcm")
}

// WAVEFORMATEX 和 WAVEHDR 的 x64 布局。
type waveFormat struct {
	format, channels     uint16
	rate, bytesPerSecond uint32
	align, bits, extra   uint16
}
type waveHeader struct {
	data           *byte
	size, recorded uint32
	user           uintptr
	flags, loops   uint32
	next, reserved uintptr
}

const (
	waveMapper = 0xffffffff
	doneFlag   = 1
	frameBytes = 1600 // 50 ms
)

func openMic() uintptr {
	format := waveFormat{format: 1, channels: 1, rate: 16000, bytesPerSecond: 32000, align: 2, bits: 16}
	var h uintptr
	if r, _, _ := waveOpen.Call(uintptr(unsafe.Pointer(&h)), waveMapper, uintptr(unsafe.Pointer(&format)), 0, 0, 0); r != 0 {
		return 0
	}
	return h
}

type recorder struct {
	pipe     *os.File
	active   atomic.Bool
	commands chan audioCommand
	done     chan struct{}
}
type audioCommand struct {
	command
	emit emitFunc
}

func newRecorder() *recorder {
	r := &recorder{pipe: pcmPipe(), commands: make(chan audioCommand, 8), done: make(chan struct{})}
	go r.run()
	return r
}

func (r *recorder) probe() capability {
	if r.pipe == nil {
		return unavailable("no_pcm_pipe")
	}
	if r.active.Load() {
		return available("pcm")
	}
	if waveOpen.Find() != nil {
		return unavailable("no_winmm")
	}
	// 只验证默认设备能打开指定格式，不启动录音或发送数据。
	h := openMic()
	if h == 0 {
		return unavailable("no_microphone")
	}
	waveClose.Call(h)
	return available("pcm")
}

func (r *recorder) command(c command, emit emitFunc) { r.commands <- audioCommand{c, emit} }
func (r *recorder) close() {
	close(r.commands)
	<-r.done
	if r.pipe != nil {
		r.pipe.Close()
	}
}
func (r *recorder) run() {
	defer close(r.done)
	for c := range r.commands {
		if c.Cmd != "record" {
			continue
		}
		if r.pipe == nil || waveOpen.Find() != nil || !r.capture(c) {
			c.emit(recordingError(c.ID))
		}
	}
}

type waveBuffer struct {
	header  waveHeader
	samples [frameBytes]byte
}

func (b *waveBuffer) call(proc *syscall.LazyProc, h uintptr) bool {
	r, _, _ := proc.Call(h, uintptr(unsafe.Pointer(&b.header)), unsafe.Sizeof(b.header))
	return r == 0
}

// 一个协程持有设备。按提交顺序回收缓冲，stop 用 reset 取回未满一帧的尾音。
// cancel 和 EOF 直接丢弃，只有正常 stop 写结束帧。
func (r *recorder) capture(c audioCommand) bool {
	h := openMic()
	if h == 0 {
		return false
	}
	r.active.Store(true)
	stream := recording{ID: uint32(c.ID), output: r.pipe, emit: c.emit}
	var buffers [6]waveBuffer
	var pin runtime.Pinner
	pin.Pin(&buffers)
	prepared := 0
	defer func() {
		waveReset.Call(h)
		for i := 0; i < prepared; i++ {
			buffers[i].call(waveUnprepare, h)
		}
		waveClose.Call(h)
		pin.Unpin()
		r.active.Store(false)
	}()
	for i := range buffers {
		b := &buffers[i]
		b.header = waveHeader{data: &b.samples[0], size: frameBytes}
		if !b.call(wavePrepare, h) {
			return false
		}
		prepared++
		if !b.call(waveAdd, h) {
			return false
		}
	}
	if result, _, _ := waveStart.Call(h); result != 0 {
		return false
	}
	tick := time.NewTicker(10 * time.Millisecond)
	defer tick.Stop()
	deadline := time.Now().Add(5 * time.Second)
	next := 0
	for {
		stopping := false
		select {
		case cmd, open := <-r.commands:
			if !open {
				return true
			}
			if cmd.Cmd == "record" {
				cmd.emit(recordingError(cmd.ID))
				continue
			}
			if cmd.ID != c.ID {
				continue
			}
			if cmd.Cmd == "cancel" {
				return true
			}
			if result, _, _ := waveReset.Call(h); result != 0 {
				return false
			}
			stopping = true
		case <-tick.C:
			if time.Now().After(deadline) {
				return false
			}
		}
		for i := 0; i < len(buffers); i++ {
			b := &buffers[next]
			if atomic.LoadUint32(&b.header.flags)&doneFlag == 0 {
				break
			}
			n := b.header.recorded
			if n > frameBytes || n%2 != 0 {
				return false
			}
			if n > 0 {
				// 断管或短写后帧边界已不可信，让 Node 丢弃这次录音并重启小帮手。
				if stream.write(b.samples[:n]) != nil {
					os.Exit(1)
				}
				deadline = time.Now().Add(2 * time.Second)
			}
			if !stopping {
				b.header.recorded = 0
				if !b.call(waveAdd, h) {
					return false
				}
			}
			next = (next + 1) % len(buffers)
		}
		if stopping {
			if stream.end() != nil {
				os.Exit(1)
			}
			return true
		}
	}
}
