#include "notifications.h"

#include <QDBusPendingCallWatcher>
#include <QDBusPendingReply>
#include <QDBusReply>

namespace {
const QString service = "org.freedesktop.Notifications";
const QString path = "/org/freedesktop/Notifications";
const QString appName = "SpeakMore";
const QString icon = SPEAKMORE_APP_ID;
}

bool Notifications::initialize()
{
    auto call = QDBusMessage::createMethodCall(service, path, service, "GetCapabilities");
    QDBusReply<QStringList> capabilities = bus.call(call, QDBus::Block, 1000);
    available = capabilities.isValid();
    if (available) {
        bus.connect(service, path, service, "ActionInvoked", this, SLOT(invoked(uint,QString)));
        bus.connect(service, path, service, "NotificationClosed", this, SLOT(closed(uint,uint)));
    }
    return available;
}

void Notifications::show(const QJsonObject &request)
{
    if (!available)
        return;
    const auto action = request["action"].toString();
    QStringList buttons;
    if (!action.isEmpty())
        buttons << "default" << "打开";
    auto call = QDBusMessage::createMethodCall(service, path, service, "Notify");
    call << appName << 0u << icon << appName << request["message"].toString()
         << buttons << QVariantMap{{"desktop-entry", icon}} << -1;
    if (action.isEmpty()) {
        bus.send(call);
        return;
    }
    auto *watcher = new QDBusPendingCallWatcher(bus.asyncCall(call, 2500), this);
    connect(watcher, &QDBusPendingCallWatcher::finished, this, [this, watcher, action] {
        QDBusPendingReply<uint> reply = *watcher;
        if (reply.isValid())
            actions.insert(reply.value(), action);
        watcher->deleteLater();
    });
}

void Notifications::invoked(uint id, const QString &key)
{
    if (key != "default")
        return;
    const auto action = actions.take(id);
    if (!action.isEmpty())
        emit eventReady({{"event", "click"}, {"id", action}});
}

void Notifications::closed(uint id, uint)
{
    actions.remove(id);
}
