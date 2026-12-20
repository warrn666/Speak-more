package main

import (
	"encoding/binary"
	"errors"
	"io"
)

type recording struct {
	ID      uint32
	output  io.Writer
	emit    emitFunc
	started bool
}

func (r *recording) write(data []byte) error {
	if len(data) == 0 || len(data) > 65536 || len(data)%2 != 0 {
		return errors.New("无效的 PCM 帧")
	}
	if !r.started {
		r.emit(event{"event": "recording", "id": r.ID})
		r.started = true
	}
	peak := 0
	for i := 0; i < len(data); i += 2 {
		sample := int(int16(binary.LittleEndian.Uint16(data[i:])))
		peak = max(peak, sample, -sample)
	}
	if err := r.frame(data); err != nil {
		return err
	}
	r.emit(event{"event": "level", "id": r.ID, "value": float64(peak) / 32768})
	return nil
}

func (r *recording) end() error { return r.frame(nil) }
func (r *recording) frame(data []byte) error {
	buf := make([]byte, 8+len(data))
	binary.LittleEndian.PutUint32(buf, r.ID)
	binary.LittleEndian.PutUint32(buf[4:], uint32(len(data)))
	copy(buf[8:], data)
	n, err := r.output.Write(buf)
	if n != len(buf) && err == nil {
		return io.ErrShortWrite
	}
	return err
}

// Node/libuv 在 STARTUPINFO.lpReserved2 中传递 CRT fd 表。
// uint32 数量，逐 fd 一字节标志，再逐 fd 一个 x64 HANDLE（可能不对齐）。
// https://github.com/libuv/libuv/blob/v1.x/src/win/process-stdio.c
func pcmHandle(block []byte) uintptr {
	if len(block) < 4 {
		return 0
	}
	n := int(binary.LittleEndian.Uint32(block))
	const openPipe = 1 | 8
	if n < 4 || n > 255 || len(block) < 4+9*n || block[4+3]&openPipe != openPipe {
		return 0
	}
	h := binary.LittleEndian.Uint64(block[4+n+3*8:])
	if h == ^uint64(0) {
		return 0
	}
	return uintptr(h)
}
