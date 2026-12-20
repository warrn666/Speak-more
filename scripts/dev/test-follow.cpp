#include "follow-keys.h"
#include <cassert>
#include <string>
#include <vector>

int main()
{
    std::vector<std::string> out;
    auto action = [&](const char *name) { out.emplace_back(name); };
    auto forward = [&](int code, int value) {
        out.push_back(std::to_string(code) + ":" + std::to_string(value));
    };
    FollowKeys keys(KEY_RIGHTALT, action, forward);
    keys.key(1, KEY_RIGHTALT, 1, 0);
    keys.key(1, KEY_RIGHTALT, 2, 1000);
    assert(out.empty());
    keys.key(1, KEY_RIGHTALT, 0, 1999);
    assert(out == std::vector<std::string>{"dictate"});

    out.clear();
    keys.key(1, KEY_RIGHTALT, 1, 0);
    keys.key(2, KEY_TAB, 1, 10);
    keys.key(2, KEY_TAB, 2, 30);
    keys.key(2, KEY_TAB, 0, 40);
    keys.key(1, KEY_RIGHTALT, 0, 80);
    assert((out == std::vector<std::string>{"100:1", "15:1", "15:2", "15:0", "100:0"}));

    out.clear();
    keys.key(1, KEY_RIGHTALT, 1, 0);
    keys.key(2, KEY_SPACE, 1, 50);
    keys.key(1, KEY_RIGHTALT, 0, 80);
    keys.key(2, KEY_SPACE, 2, 100);
    keys.key(2, KEY_SPACE, 0, 120);
    assert(out == std::vector<std::string>{"correct"});

    out.clear();
    keys.key(1, KEY_RIGHTALT, 1, 30);
    keys.tick(2029);
    assert(keys.nextWakeup(2100) == 2030);
    assert(out.empty());
    keys.tick(2030);
    assert(keys.nextWakeup(2100) == 2100);
    assert(out == std::vector<std::string>{"cancel"});
    keys.tick(2130);
    keys.key(1, KEY_RIGHTALT, 0, 2300);
    keys.key(1, KEY_RIGHTALT, 1, 2400);
    keys.key(1, KEY_RIGHTALT, 0, 4400);
    assert((out == std::vector<std::string>{"cancel", "cancel"}));

    out.clear();
    keys.key(1, KEY_LEFTSHIFT, 1, 0);
    keys.key(2, KEY_LEFTSHIFT, 1, 5);
    keys.key(2, KEY_A, 1, 10);
    keys.remove(2);
    assert((out == std::vector<std::string>{"42:1", "30:1", "30:0"}));
    keys.key(1, KEY_RIGHTALT, 1, 20);
    keys.remove(1);
    keys.tick(3000);
    assert(out.size() == 4 && out.back() == "42:0");

    out.clear();
    FollowKeys changed(KEY_RIGHTCTRL, action, forward);
    changed.key(1, KEY_RIGHTALT, 1, 0);
    changed.key(1, KEY_RIGHTALT, 0, 20);
    changed.key(1, KEY_RIGHTCTRL, 1, 50);
    changed.key(1, KEY_RIGHTCTRL, 0, 90);
    assert((out == std::vector<std::string>{"100:1", "100:0", "dictate"}));

    out.clear();
    changed.key(1, KEY_ESC, 1, 100);
    changed.key(2, KEY_BACKSPACE, 1, 110);
    changed.remove(1);
    changed.key(2, KEY_ENTER, 1, 120);
    assert(out.back() == "28:1");
    changed.key(1, KEY_ESC, 1, 130);
    assert(out.back() == "emergency");
    changed.remove(1);
    changed.remove(2);
    assert((out == std::vector<std::string>{"1:1", "14:1", "1:0", "28:1", "emergency", "14:0", "28:0"}));
}
