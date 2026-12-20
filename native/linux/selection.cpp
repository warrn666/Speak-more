#include "selection.h"

#include <QClipboard>
#include <QDBusMetaType>
#include <QDBusReply>
#include <QDeadlineTimer>
#include <QSet>

namespace {
using Object = QPair<QString, QDBusObjectPath>;
using Children = QList<Object>;
const QString accessible = "org.a11y.atspi.Accessible";
const QString textInterface = "org.a11y.atspi.Text";
constexpr uint active = 1u << 1;
constexpr uint focused = 1u << 12;

QString selectedText(const QDBusConnection &bus)
{
    // 不让大型文档或卡住的应用耗尽 Node 的 3.5 秒期限。
    QDeadlineTimer deadline(1400);
    auto call = [&](const Object &object, const QString &interface, const QString &method,
                    const QVariantList &args = {}) {
        if (deadline.hasExpired())
            return QDBusMessage();
        auto message = QDBusMessage::createMethodCall(object.first, object.second.path(), interface, method);
        message.setArguments(args);
        return bus.call(message, QDBus::Block, 150);
    };
    auto children = [&](const Object &object) {
        QDBusReply<Children> reply = call(object, accessible, "GetChildren");
        return reply.value();
    };

    auto selection = [&](const Object &object) -> QString {
        QDBusReply<int> count = call(object, textInterface, "GetNSelections");
        if (count.value() < 1)
            return {};
        const auto range = call(object, textInterface, "GetSelection", {0});
        if (range.signature() != "ii")
            return {};
        const int start = range.arguments().at(0).toInt();
        const int end = range.arguments().at(1).toInt();
        if (start < 0 || end <= start)
            return {};
        QDBusReply<QString> text = call(object, textInterface, "GetText", {start, end});
        return text.value();
    };

    const Object desktop{"org.a11y.atspi.Registry", QDBusObjectPath("/org/a11y/atspi/accessible/root")};
    QSet<Object> visited;
    for (const auto &app : children(desktop)) {
        // 只深入活动窗口，避免后台编辑器残留的选区。
        Children queue = children(app);
        const auto windows = queue.size();
        for (qsizetype i = 0; i < queue.size(); ++i) {
            if (deadline.hasExpired())
                return {};
            const Object object = queue.at(i);
            if (visited.contains(object))
                continue;
            visited.insert(object);
            QDBusReply<QList<uint>> states = call(object, accessible, "GetState");
            const uint state = states.value().value(0);
            if (state & focused) {
                const auto text = selection(object);
                if (!text.isEmpty())
                    return text;
            }
            if (i >= windows || (state & active))
                queue.append(children(object));
        }
    }
    return {};
}
}

QJsonObject Selection::initialize(QClipboard *clipboard)
{
    if (clipboard && clipboard->supportsSelection())
        primary = clipboard;
    worker.setMaxThreadCount(1);
    qDBusRegisterMetaType<Object>();
    qDBusRegisterMetaType<Children>();
    qDBusRegisterMetaType<QList<uint>>();
    auto get = QDBusMessage::createMethodCall("org.a11y.Bus", "/org/a11y/bus", "org.a11y.Bus", "GetAddress");
    QDBusReply<QString> address = QDBusConnection::sessionBus().call(get, QDBus::Block, 500);
    if (!address.value().isEmpty())
        bus = QDBusConnection::connectToBus(address.value(), "speakmore-atspi");
    if (bus.isConnected())
        return {{"available", true}, {"level", "direct"}};
    if (primary)
        return {{"available", true}, {"level", "primary"}};
    return {{"available", false}, {"level", "none"}, {"reason", "unavailable"}};
}

void Selection::read(qint64 id)
{
    if (!bus.isConnected())
        return reply(id, {});
    worker.start([this, id] {
        const auto text = selectedText(bus);
        QMetaObject::invokeMethod(this, [this, id, text] { reply(id, text); });
    });
}

void Selection::reply(qint64 id, const QString &text)
{
    QJsonObject event{{"event", "selection"}, {"id", id}, {"text", text}};
    if (!text.isEmpty()) {
        event["via"] = "direct";
    } else if (primary) {
        // Qt 主线程上读取，保持普通剪贴板不变。
        event["text"] = primary->text(QClipboard::Selection);
        event["via"] = "primary";
    }
    if (event["text"].toString().isEmpty()) {
        event["via"] = QJsonValue::Null;
        event["reason"] = (primary || bus.isConnected()) ? "none" : "unavailable";
    }
    emit eventReady(event);
}
