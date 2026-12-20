package main

import (
	"bytes"
	"testing"
)

func TestRecordingFrames(t *testing.T) {
	var out bytes.Buffer
	var events []event
	stream := recording{ID: 0x12345678, output: &out, emit: func(e event) { events = append(events, e) }}
	if err := stream.write([]byte{0, 128, 0, 64}); err != nil {
		t.Fatal(err)
	}
	if err := stream.end(); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(out.Bytes(), []byte{120, 86, 52, 18, 4, 0, 0, 0, 0, 128, 0, 64, 120, 86, 52, 18, 0, 0, 0, 0}) {
		t.Fatal(out.Bytes())
	}
	if len(events) != 2 || events[0]["event"] != "recording" || events[1]["event"] != "level" || events[1]["id"] != uint32(0x12345678) || events[1]["value"] != 1.0 {
		t.Fatal(events)
	}
	for _, bad := range [][]byte{nil, {1}, make([]byte, 65538)} {
		if stream.write(bad) == nil {
			t.Fatal("不应写出无效 PCM 帧")
		}
	}
}

func TestNodePCMHandle(t *testing.T) {
	// libuv 启动块，五个 fd，第 3 个管道句柄不按 8 字节对齐。
	block := make([]byte, 49)
	block[0], block[7] = 5, 9
	block[33], block[37] = 0x58, 1
	if got := pcmHandle(block); got != 0x100000058 {
		t.Fatalf("句柄 = %#x", got)
	}
	for i := 0; i < len(block); i++ {
		if pcmHandle(block[:i]) != 0 {
			t.Fatal("接受了不完整的启动块")
		}
	}
	block[7] = 1
	if pcmHandle(block) != 0 {
		t.Fatal("接受了普通文件")
	}
}
