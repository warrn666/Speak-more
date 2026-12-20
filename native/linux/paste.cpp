#include "paste.h"

#include <QClipboard>
#include <QEventLoop>
#include <QGuiApplication>
#include <linux/input-event-codes.h>
#include <unistd.h>

Paste::Paste(QClipboard *clipboard) : clipboard(clipboard)
{
    discovery.setSingleShot(true);
    connect(&discovery, &QTimer::timeout, this, &Paste::report);
    restoreTimer.setSingleShot(true);
    connect(&restoreTimer, &QTimer::timeout, this, &Paste::restore);
}

Paste::~Paste()
{
    restore();
    detach();
}

void Paste::report()
{
    if (reported)
        return;
    reported = true;
    discovery.stop();
    emit ready(direct ? "direct" : !clipboard ? "none" : keyboard ? "shortcut" : "clipboard");
}

void Paste::attach(int fd)
{
    senderContext = ei_new_sender(nullptr);
    if (!senderContext) {
        ::close(fd);
        return report();
    }
    ei_configure_name(senderContext, "SpeakMore");
    if (ei_setup_backend_fd(senderContext, fd) != 0)
        return detach();
    notifier = new QSocketNotifier(ei_get_fd(senderContext), QSocketNotifier::Read, this);
    connect(notifier, &QSocketNotifier::activated, this, &Paste::dispatch);
    discovery.start(2000);
}

void Paste::detach()
{
    if (notifier) {
        notifier->setEnabled(false);
        notifier->deleteLater();
        notifier = nullptr;
    }
    if (direct)
        direct = ei_device_unref(direct);
    if (keyboard)
        keyboard = ei_device_unref(keyboard);
    if (senderContext)
        senderContext = ei_unref(senderContext);
    report();
}

void Paste::dispatch()
{
    ei_dispatch(senderContext);
    while (auto event = ei_get_event(senderContext)) {
        auto device = ei_event_get_device(event);
        switch (ei_event_get_type(event)) {
        case EI_EVENT_PONG:
            emit pong(ei_ping_get_id(ei_event_pong_get_ping(event)));
            break;
        case EI_EVENT_DISCONNECT:
            ei_event_unref(event);
            return detach();
        case EI_EVENT_SEAT_ADDED:
            ei_seat_bind_capabilities(ei_event_get_seat(event), EI_DEVICE_CAP_KEYBOARD, EI_DEVICE_CAP_TEXT, nullptr);
            break;
        case EI_EVENT_DEVICE_RESUMED:
            if (!direct && ei_device_has_capability(device, EI_DEVICE_CAP_TEXT))
                direct = ei_device_ref(device);
            if (!keyboard && ei_device_has_capability(device, EI_DEVICE_CAP_KEYBOARD))
                keyboard = ei_device_ref(device);
            break;
        case EI_EVENT_DEVICE_PAUSED:
        case EI_EVENT_DEVICE_REMOVED:
            if (device == direct && direct)
                direct = ei_device_unref(direct);
            if (device == keyboard && keyboard)
                keyboard = ei_device_unref(keyboard);
            break;
        default:
            break;
        }
        ei_event_unref(event);
    }
    if (direct)
        report();
    else if (keyboard && !reported && discovery.remainingTime() > 200)
        discovery.start(200); // 文本设备可能在键盘之后到达。
}

bool Paste::copy(const QString &text)
{
    if (!clipboard)
        return false;
    clipboard->setText(text);
    return clipboard->ownsClipboard();
}

void Paste::restore()
{
    if (saved && temporary && clipboard->ownsClipboard() && clipboard->mimeData() == temporary) {
        if (saved->formats().isEmpty())
            clipboard->clear();
        else
            clipboard->setMimeData(saved.release());
    }
    saved.reset();
    temporary.clear();
}

// D-Bus 与 libei 是两条独立通道，等 EIS 处理完先前的输入才能切回。
bool Paste::synchronize()
{
    if (!senderContext)
        return false;
    auto ping = ei_new_ping(senderContext);
    if (!ping)
        return false;
    QEventLoop loop;
    bool done = false;
    connect(this, &Paste::pong, &loop, [&](quint64 reply) {
        if (reply == ei_ping_get_id(ping)) {
            done = true;
            loop.quit();
        }
    });
    QTimer::singleShot(300, &loop, &QEventLoop::quit);
    ei_ping(ping);
    loop.exec();
    ei_ping_unref(ping);
    // 断开时 libei 也可能合成一个 pong。
    return done && senderContext;
}

bool Paste::paste(const QString &mode, const QString &text, const std::function<bool()> &verify)
{
    if (mode == "direct" && direct && !text.contains(QChar::Null)) {
        // libei 1.6 会丢弃达到 255 字节的文本事件。只在 UTF-8 码点边界分帧。
        const auto utf8 = text.toUtf8();
        ei_device_start_emulating(direct, ++sequence);
        for (qsizetype start = 0; start < utf8.size();) {
            auto end = qMin(start + 254, utf8.size());
            while (end < utf8.size() && (utf8[end] & 0xc0) == 0x80)
                --end;
            ei_device_text_utf8(direct, utf8.mid(start, end - start).constData());
            ei_device_frame(direct, ei_now(senderContext));
            start = end;
        }
        ei_device_stop_emulating(direct);
        return true;
    }
    if (mode != "shortcut" || !keyboard || !clipboard)
        return false;

    // 只在模拟粘贴时临时借用剪贴板。用户在此期间复制了别的内容就不还原。
    if (!temporary || !clipboard->ownsClipboard() || clipboard->mimeData() != temporary) {
        saved = std::make_unique<QMimeData>();
        if (const auto *old = clipboard->mimeData())
            for (const auto &format : old->formats())
                saved->setData(format, old->data(format));
    }
    if (!copy(text))
        return false;
    temporary = clipboard->mimeData();
    // 先让合成器处理剪贴板变更，再通过独立的 EIS 连接发按键。
    QGuiApplication::sync();
    restoreTimer.start(500);
    if ((verify && !verify()) || !keyboard || !temporary || !clipboard->ownsClipboard())
        return false;
    auto key = [this](int code, bool press) {
        ei_device_keyboard_key(keyboard, code, press);
        ei_device_frame(keyboard, ei_now(senderContext));
    };
    ei_device_start_emulating(keyboard, ++sequence);
    key(KEY_LEFTCTRL, true);
    key(KEY_V, true);
    key(KEY_V, false);
    key(KEY_LEFTCTRL, false);
    ei_device_stop_emulating(keyboard);
    return true;
}
