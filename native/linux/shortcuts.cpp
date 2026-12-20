#include "shortcuts.h"

#include <QDBusMetaType>
#include <QDBusPendingCallWatcher>
#include <QDBusReply>
#include <QDir>
#include <QFile>
#include <QStandardPaths>
#include <QUuid>

namespace {
const QString service = "org.freedesktop.portal.Desktop";
const QString path = "/org/freedesktop/portal/desktop";
const QString shortcuts = "org.freedesktop.portal.GlobalShortcuts";
const QString requestInterface = "org.freedesktop.portal.Request";
const QString sessionInterface = "org.freedesktop.portal.Session";

QString promptMarker()
{
    return QStandardPaths::writableLocation(QStandardPaths::GenericDataLocation)
        + "/speakmore/shortcuts-prompted";
}

QString token()
{
    return "sm" + QUuid::createUuid().toString(QUuid::Id128);
}
}

Shortcuts::Shortcuts()
{
    qDBusRegisterMetaType<Entries::value_type>();
    qDBusRegisterMetaType<Entries>();
    timeout.setSingleShot(true);
    connect(&timeout, &QTimer::timeout, this, &Shortcuts::failed);
}

Shortcuts::~Shortcuts()
{
    close();
}

void Shortcuts::close()
{
    timeout.stop();
    if (!pending.isEmpty()) {
        bus.send(QDBusMessage::createMethodCall(service, pending, requestInterface, "Close"));
        pending.clear();
    }
    if (!session.isEmpty()) {
        bus.send(QDBusMessage::createMethodCall(service, session, sessionInterface, "Close"));
        session.clear();
    }
}

void Shortcuts::failed()
{
    const bool opening = session.isEmpty();
    close();
    if (opening)
        emit ready(false);
    else
        report({});
}

void Shortcuts::open()
{
    if (!bus.isConnected())
        return failed();
    auto get = QDBusMessage::createMethodCall(service, path, "org.freedesktop.DBus.Properties", "Get");
    get << shortcuts << QStringLiteral("version");
    QDBusReply<QDBusVariant> reply = bus.call(get, QDBus::Block, 2000);
    version = reply.isValid() ? reply.value().variant().toUInt() : 0;
    if (version == 0)
        return failed();
    request("CreateSession", {}, {{"session_handle_token", token()}});
}

void Shortcuts::request(const QString &name, QVariantList arguments, QVariantMap options)
{
    method = name;
    const auto handle = token();
    options["handle_token"] = handle;
    pending = path + "/request/" + bus.baseService().mid(1).replace('.', '_') + "/" + handle;
    if (!bus.connect(service, pending, requestInterface, "Response", this, SLOT(response(uint,QVariantMap))))
        return failed();
    auto call = QDBusMessage::createMethodCall(service, path, shortcuts, name);
    arguments.append(options);
    call.setArguments(arguments);
    QDBusReply<QDBusObjectPath> reply = bus.call(call, QDBus::Block, 3000);
    if (!reply.isValid() || reply.value().path() != pending)
        return failed();
    timeout.start(name == "BindShortcuts" ? 120000 : 5000);
}

void Shortcuts::bind(const QJsonArray &bindings)
{
    actions.clear();
    for (const auto &binding : bindings) {
        auto properties = binding.toObject().toVariantMap();
        const auto id = properties.take("id").toString();
        actions.append({id, properties});
    }
    if (session.isEmpty())
        return report({});
    if (pending.isEmpty())
        request("ListShortcuts", {QVariant::fromValue(QDBusObjectPath(session))});
}

void Shortcuts::response(uint code, const QVariantMap &results)
{
    if (pending.isEmpty())
        return;
    bus.disconnect(service, pending, requestInterface, "Response", this, SLOT(response(uint,QVariantMap)));
    pending.clear();
    timeout.stop();
    if (code != 0 && !(method == "BindShortcuts" && code == 1))
        return failed();
    if (method == "CreateSession") {
        session = results.value("session_handle").toString();
        if (session.isEmpty())
            return failed();
        bus.connect(service, session, sessionInterface, "Closed", this, SLOT(failed()));
        for (const auto name : {"Activated", "Deactivated"})
            bus.connect(service, path, shortcuts, name, this, SLOT(activated(QDBusMessage)));
        bus.connect(service, path, shortcuts, "ShortcutsChanged", this, SLOT(changed(QDBusMessage)));
        emit ready(true);
        return;
    }
    const auto handle = QVariant::fromValue(QDBusObjectPath(session));
    if (method == "BindShortcuts") {
        // 取消后列表也可能为空，只记弹框已处理，具体按键始终以 portal 为准。
        QFile marker(promptMarker());
        if (!QDir().mkpath(QFileInfo(marker).absolutePath()) || !marker.open(QIODevice::WriteOnly))
            qWarning("Could not save shortcut prompt state");
        return request("ListShortcuts", {handle});
    }
    const auto entries = qdbus_cast<Entries>(results.value("shortcuts"));
    if (entries.isEmpty() && !attempted && !actions.isEmpty() && !QFile::exists(promptMarker())) {
        attempted = true;
        return request("BindShortcuts", {handle, QVariant::fromValue(actions), QString("")});
    }
    report(entries);
}

void Shortcuts::report(const Entries &entries)
{
    QJsonObject bindings;
    QJsonArray rejected;
    for (const auto &action : actions) {
        bindings[action.first] = "";
        if (session.isEmpty())
            rejected.append(action.first);
    }
    QJsonObject event{{"event", "bound"}, {"rejected", rejected}};
    if (version == 0)
        return emit eventReady(event);
    for (const auto &[id, properties] : entries)
        if (bindings.contains(id))
            bindings[id] = properties.value("trigger_description").toString().trimmed();
    event["bindings"] = bindings;
    event["configurable"] = version >= 2 && !session.isEmpty();
    if (session.isEmpty())
        event["reason"] = "unavailable";
    emit eventReady(event);
}

void Shortcuts::activated(const QDBusMessage &message)
{
    const auto args = message.arguments();
    if (args.size() != 4 || session.isEmpty() || args[0].value<QDBusObjectPath>().path() != session)
        return;
    for (const auto &action : actions) {
        if (action.first == args[1].toString()) {
            emit eventReady({{"event", "binding"}, {"source", "portal"}, {"action", action.first},
                             {"down", message.member() == "Activated"}, {"timestamp", args[2].toLongLong()}});
            return;
        }
    }
}

void Shortcuts::configure(qint64 id)
{
    if (version < 2 || session.isEmpty()) {
        emit eventReady({{"event", "configured"}, {"id", id}, {"ok", false},
                         {"reason", version < 2 ? "unsupported" : "unavailable"}});
        return;
    }
    auto call = QDBusMessage::createMethodCall(service, path, shortcuts, "ConfigureShortcuts");
    call << QDBusObjectPath(session) << QString("") << QVariantMap{};
    auto *watcher = new QDBusPendingCallWatcher(bus.asyncCall(call, 2500), this);
    connect(watcher, &QDBusPendingCallWatcher::finished, this, [this, id, watcher] {
        QJsonObject result{{"event", "configured"}, {"id", id}, {"ok", !watcher->isError()}};
        if (watcher->isError())
            result["reason"] = "unavailable";
        emit eventReady(result);
        watcher->deleteLater();
    });
}

void Shortcuts::changed(const QDBusMessage &message)
{
    const auto args = message.arguments();
    if (args.size() == 2 && !session.isEmpty() && args[0].value<QDBusObjectPath>().path() == session
        && pending.isEmpty() && !actions.isEmpty())
        report(qdbus_cast<Entries>(args[1]));
}
