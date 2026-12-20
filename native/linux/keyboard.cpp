// 仅在 --follow-mode 子进程里运行。只向父进程报告状态、心跳和动作，不传原始按键。
#include "follow-keys.h"

#include <algorithm>
#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstring>
#include <dirent.h>
#include <fcntl.h>
#include <linux/uinput.h>
#include <poll.h>
#include <string>
#include <sys/inotify.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <unistd.h>
#include <vector>

namespace {
constexpr char virtualName[] = "SpeakMore virtual keyboard";
volatile sig_atomic_t stopping = 0;

long nowMs()
{
    using namespace std::chrono;
    return duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count();
}

void report(const char *name)
{
    if (puts(name) < 0 || fflush(stdout) < 0)
        stopping = 1;
}

bool setupKeyboard(int fd)
{
    if (ioctl(fd, UI_SET_EVBIT, EV_KEY) || ioctl(fd, UI_SET_EVBIT, EV_SYN) || ioctl(fd, UI_SET_EVBIT, EV_LED))
        return false;
    for (int k = 1; k < BTN_TRIGGER_HAPPY; ++k)
        if ((k < BTN_MISC || k >= KEY_OK) && ioctl(fd, UI_SET_KEYBIT, k))
            return false;
    for (int led = 0; led <= LED_KANA; ++led)
        if (ioctl(fd, UI_SET_LEDBIT, led))
            return false;
    uinput_setup setup{};
    setup.id = {BUS_VIRTUAL, 0x1d6b, 0x4b47, 1};
    std::strcpy(setup.name, virtualName);
    return ioctl(fd, UI_DEV_SETUP, &setup) == 0 && ioctl(fd, UI_DEV_CREATE) == 0;
}

struct Keyboard {
    std::string path;
    bool grabbed = false;
};

using Devices = std::map<int, Keyboard>;
using Bits = std::array<unsigned char, (KEY_CNT + 7) / 8>;

bool isKeyboard(int fd)
{
    char name[128]{};
    Bits bits{};
    if (ioctl(fd, EVIOCGNAME(sizeof(name)), name) < 0 || !std::strcmp(name, virtualName)
        || ioctl(fd, EVIOCGBIT(EV_KEY, sizeof(bits)), bits.data()) < 0)
        return false;
    for (int key : {KEY_A, KEY_Z, KEY_SPACE, KEY_ENTER})
        if (!(bits[key / 8] & (1 << (key % 8))))
            return false;
    return true;
}

bool scan(Devices &devices)
{
    DIR *dir = opendir("/dev/input");
    if (!dir)
        return false;
    bool denied = false;
    while (auto *entry = readdir(dir)) {
        if (std::strncmp(entry->d_name, "event", 5))
            continue;
        auto path = std::string("/dev/input/") + entry->d_name;
        if (std::any_of(devices.begin(), devices.end(), [&](const auto &it) { return it.second.path == path; }))
            continue;
        int fd = open(path.c_str(), O_RDWR | O_NONBLOCK | O_CLOEXEC);
        if (fd < 0) {
            denied |= errno == EACCES || errno == EPERM;
            continue;
        }
        int clock = CLOCK_MONOTONIC;
        if (!isKeyboard(fd) || ioctl(fd, EVIOCSCLOCKID, &clock) < 0) {
            close(fd);
            continue;
        }
        devices.emplace(fd, Keyboard{path});
    }
    closedir(dir);
    return !denied;
}

const char *grab(Devices &devices, bool readable)
{
    if (devices.empty())
        return readable ? "no_keyboard" : "keyboard_denied";
    bool active = false, waiting = false;
    for (auto &[fd, keyboard] : devices) {
        if (!keyboard.grabbed) {
            // 先丢掉独占前已传给桌面的事件。按住时等下一轮，避免桌面收不到松开。
            input_event pending[64];
            while (read(fd, pending, sizeof pending) > 0) {}
            Bits held{};
            if (ioctl(fd, EVIOCGKEY(sizeof(held)), held.data()) < 0)
                continue;
            if (held != Bits{}) {
                waiting = true;
                continue;
            }
            keyboard.grabbed = ioctl(fd, EVIOCGRAB, 1) == 0;
        }
        active |= keyboard.grabbed;
    }
    return active ? "active" : waiting ? "waiting_release" : "grab_failed";
}

void leds(int output, const Devices &devices)
{
    input_event events[16];
    const auto size = read(output, events, sizeof events);
    for (int i = 0; i < size / long(sizeof(input_event)); ++i) {
        if (events[i].type != EV_LED)
            continue;
        const input_event frame[] = {events[i], {}};
        for (const auto &[fd, keyboard] : devices)
            if (keyboard.grabbed) {
                // 有些键盘没有对应的灯，写灯失败不应中断按键转发。
                [[maybe_unused]] const auto written = write(fd, frame, sizeof frame);
            }
    }
}

void run(int output, int watch, int keyCode)
{
    Devices devices;
    const char *failure = nullptr;
    FollowOutput frames([&](int type, int code, int value) {
        input_event event{};
        event.type = type;
        event.code = code;
        event.value = value;
        if (write(output, &event, sizeof event) != sizeof event)
            failure = "write_failed";
    });
    FollowKeys keys(keyCode, [&](const char *action) {
        if (!std::strcmp(action, "emergency"))
            failure = action;
        else
            report(action);
    }, [&](int code, int value) { frames.send(EV_KEY, code, value); });
    auto remove = [&](int fd) {
        keys.remove(fd);
        frames.send(EV_SYN, SYN_REPORT, 0);
        close(fd); // 释放 EVIOCGRAB
        devices.erase(fd);
    };

    long heartbeat = 0, lastReply = nowMs(), rescan = lastReply + 300;
    std::string status;
    bool readable = true;
    // 给合成器 300 ms 识别新设备，且在看门狗第一次应答前不独占。
    bool connected = false, scanned = false;
    while (!stopping && !failure) {
        const long now = nowMs();
        if (now - lastReply >= 1000)
            break;
        if (now >= heartbeat) {
            report("heartbeat");
            heartbeat = now + 100;
        }
        if (connected && rescan && now >= rescan) {
            readable = scan(devices);
            scanned = true;
            rescan = 0;
        }
        if (scanned) {
            const char *state = grab(devices, readable);
            if (status != state) {
                status = state;
                report(state);
            }
        }
        keys.tick(now);
        std::vector<pollfd> polls{{STDIN_FILENO, POLLIN, 0}, {watch, POLLIN, 0}, {output, POLLIN, 0}};
        for (const auto &entry : devices)
            polls.push_back({entry.first, POLLIN, 0});
        const auto timeout = std::max(0L, keys.nextWakeup(heartbeat) - nowMs());
        if (poll(polls.data(), polls.size(), int(timeout)) < 0) {
            if (errno == EINTR)
                continue;
            failure = "input_failed";
            break;
        }
        if (polls[0].revents) {
            char replies[64];
            const auto count = read(STDIN_FILENO, replies, sizeof replies);
            if (count <= 0)
                break;
            for (int i = 0; i < count; ++i) {
                if (replies[i] == 'H') {
                    frames.hold();
                    report("held");
                } else if (replies[i] == 'R' || replies[i] == 'D') {
                    frames.release(replies[i] == 'R');
                }
            }
            lastReply = nowMs();
            connected = true;
        }
        if (polls[1].revents) {
            char buffer[4096];
            if (read(watch, buffer, sizeof buffer) <= 0)
                failure = "input_failed";
            rescan = nowMs() + 200; // 等 udev 授权
        }
        if (polls[2].revents & (POLLERR | POLLHUP))
            failure = "write_failed";
        if (polls[2].revents & POLLIN)
            leds(output, devices);
        for (size_t i = 3; i < polls.size() && !failure; ++i) {
            if (!polls[i].revents)
                continue;
            int fd = polls[i].fd;
            input_event events[64];
            auto size = read(fd, events, sizeof events);
            if (size <= 0) {
                if (size == 0 || (errno != EAGAIN && errno != EINTR)) {
                    remove(fd);
                    rescan = nowMs() + 200;
                }
                continue;
            }
            if (!devices.at(fd).grabbed)
                continue;
            for (int j = 0; j < size / long(sizeof(input_event)) && !failure; ++j) {
                const auto &e = events[j];
                if (e.type == EV_KEY && e.code < KEY_CNT)
                    keys.key(fd, e.code, e.value, e.input_event_sec * 1000 + e.input_event_usec / 1000);
                if (e.type == EV_SYN) {
                    if (e.code == SYN_DROPPED)
                        failure = "input_failed"; // 已无法确定按键状态，松开并退回 portal。
                    else
                        frames.send(e.type, e.code, e.value);
                }
            }
        }
    }
    frames.release(false);
    while (!devices.empty())
        remove(devices.begin()->first);
    if (failure)
        report(failure);
    usleep(50000);
}
} // namespace

int runKeyboard(int keyCode)
{
    const rlimit noCore{};
    setrlimit(RLIMIT_CORE, &noCore);
    for (int sig : {SIGINT, SIGTERM, SIGHUP})
        signal(sig, [](int) { stopping = 1; });
    if (prctl(PR_SET_PDEATHSIG, SIGKILL) < 0 || getppid() == 1)
        return 1;
    const int output = open("/dev/uinput", O_RDWR | O_NONBLOCK | O_CLOEXEC);
    if (output < 0 || !setupKeyboard(output)) {
        report(output < 0 ? "uinput_denied" : "uinput_failed");
        return 1;
    }
    int watch = inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
    if (watch < 0 || inotify_add_watch(watch, "/dev/input", IN_CREATE | IN_ATTRIB | IN_MOVED_TO) < 0) {
        report("input_failed");
        return 1;
    }
    run(output, watch, keyCode);
    ioctl(output, UI_DEV_DESTROY);
    close(output);
    close(watch);
    return 0;
}
