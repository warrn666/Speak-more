#include "target-window.h"
#include "paste.h"
#include "follow-mode.h"

#include <QDBusConnectionInterface>
#include <QDBusMessage>
#include <QDBusReply>
#include <QEventLoop>
#include <QJsonDocument>
#include <QStandardPaths>
#include <QTemporaryFile>
#include <QTimer>
#include <QUuid>

namespace {
// 只传窗口标识和切换参数。听写文字不进脚本或总线。
constexpr auto script = R"JS(
(function (options) {
    function id(w) { return w ? String(w.internalId) : ""; }
    function find(list, match) {
        for (let i = 0; i < list.length; ++i)
            if (match(list[i])) return list[i];
    }
    const windows = workspace.stackingOrder;
    const lookup = key => find(windows, w => !w.deleted && id(w) === key);
    const target = lookup(options.target);
    if (options.from && target && id(workspace.activeWindow) === options.from) {
        const desktops = target.desktops;
        if (desktops.length && !find(desktops, d => d.id === workspace.currentDesktop.id))
            workspace.currentDesktop = desktops[0];
        if (target.minimized) target.minimized = false;
        workspace.activeWindow = target;
    }
    if (options.restore) {
        const previous = lookup(options.restore);
        const desktop = find(workspace.desktops, d => d.id === options.desktop);
        if (desktop && workspace.currentDesktop.id !== desktop.id)
            workspace.currentDesktop = desktop;
        if (previous && id(workspace.activeWindow) !== options.restore)
            workspace.activeWindow = previous;
        if (target && options.minimized) target.minimized = true;
    }
    const state = {active: id(workspace.activeWindow), found: !!target,
                   minimized: !!target && target.minimized, desktop: workspace.currentDesktop.id};
    callDBus(options.service, options.path, "io.github.warrn666.SpeakMore.Target", "result", JSON.stringify(state));
})
)JS";

QString uuid()
{
    return QUuid::createUuid().toString(QUuid::Id128);
}
}

bool TargetWindow::initialize()
{
    auto bus = QDBusConnection::sessionBus();
    if (!bus.isConnected())
        return false;
    owner = bus.interface()->serviceOwner("org.kde.KWin").value();
    return !owner.isEmpty() && run().contains("active");
}

void TargetWindow::result(const QString &json)
{
    if (!calledFromDBus() || message().service() != owner)
        return;
    response = QJsonDocument::fromJson(json.toUtf8()).object();
    emit received();
}

QJsonObject TargetWindow::run(const QJsonObject &options)
{
    if (owner.isEmpty())
        return {};
    auto bus = QDBusConnection::sessionBus();
    const auto name = "speakmore_" + uuid();
    const auto path = "/" + name;
    auto params = options;
    params["service"] = bus.baseService();
    params["path"] = path;
    const auto source = QByteArray(script) + "(" + QJsonDocument(params).toJson(QJsonDocument::Compact) + ");";
    const auto dir = QStandardPaths::writableLocation(QStandardPaths::RuntimeLocation);
    QTemporaryFile file(dir + "/speakmore-XXXXXX.js");
    if (dir.isEmpty() || !file.open() || file.write(source) != source.size() || !file.flush())
        return {};
    if (!bus.registerObject(path, this, QDBusConnection::ExportAllSlots))
        return {};

    // 每次使用不同的回调路径，超时后迟到的回执不能确认下一次切换。
    const auto scripting = [&](const QString &method) {
        return QDBusMessage::createMethodCall(owner, "/Scripting", "org.kde.kwin.Scripting", method);
    };
    response = {};
    const QDBusReply<int> loaded = bus.call(scripting("loadScript") << file.fileName() << name, QDBus::Block, 150);
    if (loaded.isValid() && loaded.value() >= 0) {
        QEventLoop loop;
        connect(this, &TargetWindow::received, &loop, &QEventLoop::quit);
        QTimer::singleShot(250, &loop, &QEventLoop::quit);
        const auto object = "/Scripting/Script" + QString::number(loaded.value());
        bus.asyncCall(QDBusMessage::createMethodCall(owner, object, "org.kde.kwin.Script", "run"), 250);
        loop.exec();
    }
    bus.send(scripting("unloadScript") << name);
    bus.unregisterObject(path);
    return response;
}

QJsonObject TargetWindow::capture(qint64 id)
{
    window = run()["active"].toString();
    token.clear();
    if (window.isEmpty())
        return {{"event", "targetCaptured"}, {"id", id}, {"target", QJsonValue::Null}, {"reason", "failed"}};
    token = uuid();
    return {{"event", "targetCaptured"}, {"id", id}, {"target", token}};
}

QJsonObject TargetWindow::write(const QJsonObject &request, Paste &paste, FollowMode &follow)
{
    QJsonObject reply{{"event", "targetPasted"}, {"id", request["id"]}, {"ok", false},
                      {"focusRestored", true}, {"reason", "failed"}};
    if (token.isEmpty() || request["target"] != token)
        return reply;
    token.clear();
    const auto text = request["text"].toString();
    const auto mode = request["mode"].toString();
    if (text.isEmpty() || (mode != "direct" && mode != "shortcut"))
        return reply;

    const auto state = run({{"target", window}});
    if (state["found"] == false) {
        reply["reason"] = "missing";
        return reply;
    }
    const auto previous = state["active"].toString();
    if (previous.isEmpty() || !state["found"].toBool())
        return reply;
    const bool switched = previous != window;
    auto active = [&](const QJsonObject &current) {
        return current["found"].toBool() && current["active"] == window;
    };
    // 模拟粘贴准备剪贴板时可能处理桌面事件，在发 Ctrl+V 前再核对一次。
    auto verify = [&] { return active(run({{"target", window}})); };
    auto send = [&] {
        if (paste.paste(mode, text, verify))
            return true;
        return mode == "direct" && paste.paste("shortcut", text, verify);
    };
    bool ok = false;
    if (!switched) {
        ok = send();
    } else {
        if (!follow.holdKeys())
            return reply;
        const auto focused = run({{"target", window}, {"from", previous}});
        if (focused["found"] == false)
            reply["reason"] = "missing";
        // 同步超时时文字可能已写入，不再模拟粘贴。
        if (active(focused))
            ok = send() && paste.synchronize();
        // 即使激活超时或发送失败也尝试还原。恢复失败不能再次发送文字。
        const auto restored = run({{"target", window}, {"restore", previous},
                                   {"desktop", state["desktop"]}, {"minimized", state["minimized"]}});
        const bool returned = restored["active"] == previous;
        follow.releaseKeys(returned);
        reply["focusRestored"] = returned;
    }
    if (ok) {
        reply["ok"] = true;
        reply.remove("reason");
    }
    return reply;
}
