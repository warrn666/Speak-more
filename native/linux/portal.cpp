#include "portal.h"

#include <QDBusReply>
#include <QDBusUnixFileDescriptor>
#include <QDir>
#include <QFileInfo>
#include <QSaveFile>
#include <QStandardPaths>
#include <QUuid>

namespace {
const QString service = "org.freedesktop.portal.Desktop";
const QString path = "/org/freedesktop/portal/desktop";
const QString remote = "org.freedesktop.portal.RemoteDesktop";
const QString requestInterface = "org.freedesktop.portal.Request";
const QString sessionInterface = "org.freedesktop.portal.Session";

QString token()
{
    return "sm" + QUuid::createUuid().toString(QUuid::Id128);
}

QString tokenFile()
{
    return QStandardPaths::writableLocation(QStandardPaths::GenericDataLocation)
        + "/speakmore/remote-desktop.token";
}

void saveToken(const QString &value)
{
    if (value.isEmpty())
        return;
    const auto bytes = value.toUtf8();
    QSaveFile file(tokenFile());
    if (!QDir().mkpath(QFileInfo(file.fileName()).absolutePath()) || !file.open(QIODevice::WriteOnly)
        || !file.setPermissions(QFile::ReadOwner | QFile::WriteOwner)
        || file.write(bytes) != bytes.size() || !file.commit())
        qWarning("Could not save portal restore token");
}
}

Portal::Portal()
{
    timeout.setSingleShot(true);
    connect(&timeout, &QTimer::timeout, this, &Portal::close);
}

Portal::~Portal()
{
    close();
}

void Portal::close()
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
    emit closed();
}

void Portal::open()
{
    if (!bus.isConnected())
        return close();
    auto registration = QDBusMessage::createMethodCall(service, path, "org.freedesktop.host.portal.Registry", "Register");
    registration << QStringLiteral(SPEAKMORE_APP_ID) << QVariantMap{};
    // 旧 portal 没有 Registry，仍尝试创建会话。
    bus.call(registration, QDBus::Block, 2000);
    request("CreateSession", {}, {{"session_handle_token", token()}});
}

void Portal::request(const QString &name, QVariantList arguments, QVariantMap options)
{
    method = name;
    const auto handle = token();
    options["handle_token"] = handle;
    // 在调用之前订阅，避免漏掉紧跟在方法返回后的 Response。
    pending = path + "/request/" + bus.baseService().mid(1).replace('.', '_') + "/" + handle;
    if (!bus.connect(service, pending, requestInterface, "Response", this, SLOT(response(uint,QVariantMap))))
        return close();
    auto call = QDBusMessage::createMethodCall(service, path, remote, name);
    arguments.append(options);
    call.setArguments(arguments);
    QDBusReply<QDBusObjectPath> result = bus.call(call, QDBus::Block, 3000);
    if (!result.isValid() || result.value().path() != pending)
        return close();
    timeout.start(name == "Start" ? 120000 : 5000);
}

void Portal::response(uint code, const QVariantMap &results)
{
    if (pending.isEmpty())
        return;
    bus.disconnect(service, pending, requestInterface, "Response", this, SLOT(response(uint,QVariantMap)));
    pending.clear();
    timeout.stop();
    if (code != 0)
        return close();

    if (method == "CreateSession") {
        session = results.value("session_handle").toString();
        if (session.isEmpty())
            return close();
        bus.connect(service, session, sessionInterface, "Closed", this, SLOT(close()));
        QVariantMap options{{"types", 1u}, {"persist_mode", 2u}};
        QFile saved(tokenFile());
        if (saved.open(QIODevice::ReadOnly)) {
            auto previous = QString::fromUtf8(saved.readAll()).trimmed();
            if (!previous.isEmpty())
                options["restore_token"] = previous;
        }
        request("SelectDevices", {QVariant::fromValue(QDBusObjectPath(session))}, options);
    } else if (method == "SelectDevices") {
        request("Start", {QVariant::fromValue(QDBusObjectPath(session)), QString("")}, {});
    } else {
        if (!(results.value("devices").toUInt() & 1))
            return close();
        saveToken(results.value("restore_token").toString());
        auto call = QDBusMessage::createMethodCall(service, path, remote, "ConnectToEIS");
        call << QDBusObjectPath(session) << QVariantMap{};
        QDBusReply<QDBusUnixFileDescriptor> result = bus.call(call, QDBus::Block, 3000);
        if (!result.isValid() || !result.value().isValid())
            return close();
        emit connected(result.value().takeFileDescriptor());
    }
}
