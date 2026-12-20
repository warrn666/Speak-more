package main

import (
	"sync"
	"time"
)

type clipboardSnapshot interface {
	restore()
	release()
}

type clipboardSystem interface {
	open() bool
	sequence() uint32
	owned() bool
	close()
	save() clipboardSnapshot
	putText(string) bool
	canPaste() bool
	sendPaste() bool
}

type clipboard struct {
	mu      sync.Mutex
	system  clipboardSystem
	after   func(time.Duration, func())
	pending *borrow
}

type borrow struct {
	seq   uint32
	saved clipboardSnapshot
}

func (c *clipboard) copyText(text string, paste bool, verify func() bool) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := c.system
	if !s.open() {
		return false
	}
	if !paste {
		ok := s.putText(text)
		s.close()
		if ok && c.pending != nil {
			c.pending.saved.release()
			c.pending = nil
		}
		return ok
	}
	// 连续贴字只保存一次原内容。用户中途复制过时，从新内容开始。
	var saved clipboardSnapshot
	if prev := c.pending; prev != nil {
		if s.owned() && s.sequence() == prev.seq {
			saved = prev.saved
		} else {
			prev.saved.release()
		}
		c.pending = nil
	}
	if saved == nil {
		saved = s.save()
		if saved == nil {
			s.close()
			return false
		}
	}
	ok := s.putText(text)
	seq := s.sequence()
	s.close()
	pending := &borrow{seq, saved}
	c.pending = pending
	c.after(500*time.Millisecond, func() { c.restore(pending) })
	return ok && s.canPaste() && s.owned() && s.sequence() == seq && (verify == nil || verify()) && s.sendPaste()
}

// 检查和恢复都在打开剪贴板期间执行，防止覆盖用户刚复制的内容。
func (c *clipboard) restore(expected *borrow) {
	c.mu.Lock()
	defer c.mu.Unlock()
	p := c.pending
	if p == nil || (expected != nil && p != expected) {
		return
	}
	c.pending = nil
	defer p.saved.release()
	s := c.system
	if s.open() {
		defer s.close()
		if s.sequence() == p.seq && s.owned() {
			p.saved.restore()
		}
	}
}
