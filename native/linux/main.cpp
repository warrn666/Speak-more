#include "bar.h"
#include "follow-mode.h"
#include "notifications.h"
#include "paste.h"
#include "portal.h"
#include "recorder.h"
#include "secrets.h"
#include "selection.h"
#include "shortcuts.h"
#include "target-window.h"
#include "tray.h"

#include <QApplication>
#include <QJsonArray>
#include <QJsonDocument>
#include <csignal>
#include <cstdio>
#include <fcntl.h>
#include <memory>
#include <unistd.h>

static void sendEvent(const QJsonObject &event)
{
    puts(QJsonDocument(event).toJson(QJsonDocument::Compact).constData());
    fflush(stdout);
}

static QJsonObject unavailable(const QString &reason)
{
    return {{"available", false}, {"level", "none"}, {"reason", reason}};
}

static void command(const QJsonObject &request, Recorder &recorder, Paste &paste, TargetWindow &target, Secrets &secrets,
                    Selection &selection, Shortcuts &shortcuts, FollowMode &follow,
                    Bar &bar, Tray &tray, Notifications &notifications)
{
    const auto cmd = request["cmd"].toString();
    const auto id = request["id"].toInteger();
    const bool audio = cmd == "record" || cmd == "stop" || cmd == "cancel";
    if (cmd == "followMode") {
        follow.configure(request["enabled"].toBool(), request["keyCode"].toInt());
    } else if (cmd == "bind") {
        shortcuts.bind(request["bindings"].toArray());
    } else if (cmd == "bar" || cmd == "level") {
        bar.handle(request);
    } else if (cmd == "tray") {
        tray.replace(request);
    } else if (cmd == "notify") {
        notifications.show(request);
    } else if (id <= 0 || (audio && id > UINT32_MAX)) {
        sendEvent({{"event", "error"}, {"message", "无效请求"}});
    } else if (cmd == "configureShortcuts") {
        shortcuts.configure(id);
    } else if (cmd == "record") {
        recorder.start(id);
    } else if (cmd == "stop" || cmd == "cancel") {
        recorder.stop(id, cmd == "cancel");
    } else if (cmd == "captureTarget") {
        sendEvent(target.capture(id));
    } else if (cmd == "pasteTarget") {
        sendEvent(target.write(request, paste, follow));
    } else if (cmd == "paste" || cmd == "clipboard") {
        const bool copy = cmd == "clipboard";
        const auto text = request["text"].toString();
        const bool ok = !text.isEmpty() && (copy ? paste.copy(text)
            : paste.paste(request["mode"].toString(), text));
        QJsonObject result{{"event", copy ? "copied" : "pasted"}, {"id", id}, {"ok", ok}};
        if (!ok)
            result["reason"] = copy ? "unavailable" : "unsupported";
        sendEvent(result);
    } else if (cmd == "selection") {
        selection.read(id);
    } else if (cmd == "secretGet" || cmd == "secretSet" || cmd == "secretDelete") {
        secrets.handle(request);
    } else {
        sendEvent({{"event", "error"}, {"message", "不支持的命令"}});
    }
}

int main(int argc, char **argv)
{
    signal(SIGPIPE, SIG_IGN);
    if (argc == 3 && QByteArray(argv[1]) == "--follow-mode")
        return runKeyboard(QByteArray(argv[2]).toInt());
    const int pcm = fcntl(3, F_GETFD) < 0 ? -1 : 3;
    if (pcm >= 0)
        fcntl(pcm, F_SETFD, FD_CLOEXEC);
    std::unique_ptr<QCoreApplication> app;
    QClipboard *clipboard = nullptr;
    if (qEnvironmentVariableIsEmpty("WAYLAND_DISPLAY") && qEnvironmentVariableIsEmpty("DISPLAY")) {
        app = std::make_unique<QCoreApplication>(argc, argv);
    } else {
        // Wayland 下没有焦点窗口，使用合成器提供的 data-control。
        qputenv("QT_WAYLAND_USE_DATA_CONTROL", "1");
        // 会话环境可能残留已经失效的显示地址，保留无头退路。
        auto platforms = qgetenv("QT_QPA_PLATFORM");
        if (platforms.isEmpty())
            platforms = qEnvironmentVariableIsEmpty("WAYLAND_DISPLAY") ? "xcb" : "wayland;xcb";
        qputenv("QT_QPA_PLATFORM", platforms + ";offscreen");
        if (qEnvironmentVariableIsEmpty("QT_QUICK_BACKEND"))
            qputenv("QT_QUICK_BACKEND", "software");
        app = std::make_unique<QApplication>(argc, argv);
        QCoreApplication::setApplicationName("SpeakMore");
        QGuiApplication::setDesktopFileName(SPEAKMORE_APP_ID);
        QGuiApplication::setQuitOnLastWindowClosed(false);
        auto platform = QGuiApplication::platformName();
        if (platform.startsWith("wayland") || platform == "xcb")
            clipboard = QGuiApplication::clipboard();
    }
    Bar bar;
    Tray tray;
    Notifications notifications;
    Shortcuts shortcuts;
    FollowMode follow;
    QObject::connect(&follow, &FollowMode::eventReady, sendEvent);
    std::unique_ptr<Portal> portal;
    Paste paste(clipboard);
    TargetWindow target;
    std::unique_ptr<Recorder> recorder;
    auto probeRecording = [&] {
        if (!recorder || !recorder->available()) {
            recorder.reset();
            recorder = std::make_unique<Recorder>(pcm);
            QObject::connect(recorder.get(), &Recorder::eventReady, sendEvent);
        }
        return recorder->available() ? QJsonObject{{"available", true}, {"level", "pcm"}}
                                     : unavailable("no_pipewire");
    };
    Secrets secrets;
    Selection selection;
    QObject::connect(&selection, &Selection::eventReady, sendEvent);
    QObject::connect(&secrets, &Secrets::eventReady, app.get(), sendEvent);
    QObject::connect(&bar, &Bar::eventReady, sendEvent);
    QObject::connect(&tray, &Tray::eventReady, sendEvent);
    QObject::connect(&notifications, &Notifications::eventReady, sendEvent);
    auto openPortal = [&] {
        // 先释放旧会话和信号订阅，迟到的 Response 不得影响本次请求。
        portal.reset();
        paste.prepare();
        portal = std::make_unique<Portal>();
        QObject::connect(portal.get(), &Portal::connected, &paste, &Paste::attach);
        QObject::connect(portal.get(), &Portal::closed, &paste, &Paste::detach);
        portal->open();
    };

    QJsonObject capabilities{{"bar", bar.initialize()}, {"tray", tray.initialize()}};
    qint64 pasteRequest = 0;
    auto authorized = [&](qint64 id, const QString &name) {
        sendEvent({{"event", "authorized"}, {"id", id}, {"capability", capabilities.value(name)}});
    };
    auto authorize = [&](const QJsonObject &request) {
        const auto id = request["id"].toInteger();
        const auto name = request["name"].toString();
        if (name == "recording") {
            capabilities[name] = probeRecording();
        } else if (name == "paste") {
            auto level = capabilities.value(name).toObject()["level"].toString();
            if (!pasteRequest && level != "direct" && level != "shortcut") {
                pasteRequest = id;
                return openPortal();
            }
        } else {
            return sendEvent({{"event", "error"}, {"message", "无效请求"}});
        }
        authorized(id, name);
    };

    QByteArray pending;
    bool ready = false;
    QSocketNotifier input(STDIN_FILENO, QSocketNotifier::Read);
    auto consume = [&] {
        // 剪贴板同步时 Qt 可能处理事件，避免重入后颠倒命令顺序。
        input.setEnabled(false);
        qsizetype end;
        while (ready && (end = pending.indexOf('\n')) >= 0) {
            const auto request = QJsonDocument::fromJson(pending.left(end)).object();
            pending.remove(0, end + 1);
            if (request["cmd"] == "authorize" && request["id"].toInteger() > 0)
                authorize(request);
            else
                command(request, *recorder, paste, target, secrets, selection, shortcuts, follow, bar, tray, notifications);
        }
        input.setEnabled(true);
    };
    QObject::connect(&input, &QSocketNotifier::activated, [&] {
        char buffer[8192];
        auto n = read(STDIN_FILENO, buffer, sizeof buffer);
        if (n < 0 && errno == EINTR)
            return;
        if (n <= 0)
            return app->quit();
        pending.append(buffer, n);
        consume();
    });
    capabilities["targetWindow"] = target.initialize()
        ? QJsonObject{{"available", true}, {"level", "kwin"}} : unavailable("no_kwin");
    capabilities["notifications"] = notifications.initialize()
        ? QJsonObject{{"available", true}, {"level", "system"}} : unavailable("no_notification_service");
    auto report = [&] {
        if (ready || !capabilities.contains("hotkeys") || !capabilities.contains("paste")
            || !capabilities.contains("secrets"))
            return;
        capabilities["selection"] = selection.initialize(clipboard);
        capabilities["recording"] = probeRecording();
        sendEvent({{"event", "ready"}, {"version", 1}, {"capabilities", capabilities},
                   {"followMode", follow.capability()}});
        ready = true;
        consume();
    };
    QObject::connect(&paste, &Paste::ready, &input, [&](const QString &level) {
        capabilities["paste"] = level == "none" ? unavailable("no_display")
            : QJsonObject{{"available", true}, {"level", level}};
        if (pasteRequest) {
            authorized(pasteRequest, "paste");
            pasteRequest = 0;
        } else {
            report();
        }
    });
    QObject::connect(&secrets, &Secrets::ready, &input, [&](const QString &failure) {
        capabilities["secrets"] = failure.isEmpty()
            ? QJsonObject{{"available", true}, {"level", "keychain"}} : unavailable(failure);
        report();
    });
    QObject::connect(&shortcuts, &Shortcuts::eventReady, sendEvent);
    QObject::connect(&shortcuts, &Shortcuts::ready, &input, [&](bool available) {
        capabilities["hotkeys"] = available
            ? QJsonObject{{"available", true}, {"level", "global"}} : unavailable("unavailable");
        report();
    });
    secrets.probe();
    openPortal(); // 先在同一条总线上注册应用 ID。
    shortcuts.open();
    return app->exec();
}
