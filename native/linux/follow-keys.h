#pragma once

#include <algorithm>
#include <array>
#include <bitset>
#include <functional>
#include <linux/input.h>
#include <map>
#include <vector>

// 全部键盘共用一个热键和一把虚拟键盘。device 在移除前保持不变。
class FollowKeys {
public:
    using Action = std::function<void(const char *)>;
    using Forward = std::function<void(int, int)>;

    FollowKeys(int hotkey, Action action, Forward forward)
        : hotkey(hotkey), action(action), forward(forward) {}

    long nextWakeup(long heartbeat) const
    {
        return owner >= 0 && state == Pending ? std::min(heartbeat, deadline) : heartbeat;
    }

    void tick(long now)
    {
        if (owner >= 0 && state == Pending && now >= deadline) {
            state = Cancelled;
            action("cancel");
        }
    }

    void key(int device, int code, int value, long now)
    {
        if (code == KEY_ESC || code == KEY_BACKSPACE || code == KEY_ENTER) {
            emergency[device].set(code, value != 0);
            std::bitset<KEY_CNT> pressed;
            for (const auto &entry : emergency)
                pressed |= entry.second;
            if (pressed[KEY_ESC] && pressed[KEY_BACKSPACE] && pressed[KEY_ENTER])
                return action("emergency");
        }
        tick(now);
        if (code == hotkey && owner == device) {
            if (value == 0) {
                if (state == Pending)
                    action("dictate");
                owner = -1;
            }
            return;
        }
        if (value == 1 && owner >= 0) {
            if (state == Cancelled)
                return;
            if (code == KEY_SPACE) {
                state = Corrected;
                action("correct");
                return;
            }
            sendKey(owner, hotkey, 1);
            owner = -1;
        } else if (value == 1 && code == hotkey && !held[code]) {
            owner = device;
            deadline = now + 2000;
            state = Pending;
            return;
        }
        sendKey(device, code, value);
    }

    void remove(int device)
    {
        if (owner == device)
            owner = -1;
        auto &keys = down[device];
        for (int k = 0; k < KEY_CNT; ++k)
            if (keys[k])
                sendKey(device, k, 0);
        down.erase(device);
        emergency.erase(device);
    }

private:
    // 只有已发出按下的键才转发重复和松开。跨设备的同一个键只发首按和末次松开。
    void sendKey(int device, int code, int value)
    {
        auto &keys = down[device];
        if (value == 1) {
            if (keys[code])
                return;
            keys.set(code);
            if (++held[code] > 1)
                return;
        } else if (!keys[code]) {
            return;
        } else if (value == 0) {
            keys.reset(code);
            if (--held[code])
                return;
        }
        forward(code, value);
    }

    int hotkey;
    Action action;
    Forward forward;
    enum { Pending, Corrected, Cancelled } state = Pending;
    int owner = -1;
    long deadline = 0;
    std::map<int, std::bitset<KEY_CNT>> down;
    std::map<int, std::bitset<KEY_CNT>> emergency;
    std::array<int, KEY_CNT> held{};
};

// 暂扣的是发往虚拟键盘的帧，热键、紧急退出和看门狗继续工作。
class FollowOutput {
public:
    using Write = std::function<void(int, int, int)>;
    explicit FollowOutput(Write write) : write(write) {}

    void hold() { holding = true; }

    void send(int type, int code, int value)
    {
        if (holding)
            pending.push_back({type, code, value});
        else
            write(type, code, value);
    }

    void release(bool restored)
    {
        holding = false;
        for (const auto &event : pending) {
            // 无法确认焦点已恢复时只补松开，避免打进目标窗口或卡住修饰键。
            if (restored || event.type != EV_KEY || event.value == 0)
                write(event.type, event.code, event.value);
        }
        pending.clear();
    }

private:
    struct Event { int type, code, value; };
    Write write;
    bool holding = false;
    std::vector<Event> pending;
};
