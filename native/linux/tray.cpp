#include "tray.h"

#include <QApplication>
#include <QDBusConnection>
#include <QDBusReply>
#include <QActionGroup>
#include <QJsonArray>

QJsonObject Tray::initialize()
{
    // Watcher 在最后一个托盘宿主退出后仍可能持有总线名。
    auto get = QDBusMessage::createMethodCall("org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher",
                                             "org.freedesktop.DBus.Properties", "Get");
    get << QStringLiteral("org.kde.StatusNotifierWatcher") << QStringLiteral("IsStatusNotifierHostRegistered");
    QDBusReply<QDBusVariant> host = QDBusConnection::sessionBus().call(get, QDBus::Block, 1000);
    if (!host.isValid() || !host.value().variant().toBool())
        return {{"available", false}, {"level", "none"}, {"reason", "no_tray_host"}};
    if (!qobject_cast<QApplication *>(QCoreApplication::instance()) || !QSystemTrayIcon::isSystemTrayAvailable())
        return {{"available", false}, {"level", "none"}, {"reason", "no_system_tray"}};
    menu = std::make_unique<QMenu>();
    // Qt 找不到 -symbolic 时还会尝试同名彩色图标，只接受完整匹配。
    const auto name = QStringLiteral(SPEAKMORE_APP_ID "-symbolic");
    const auto themed = QIcon::fromTheme(name);
    icon = new QSystemTrayIcon(themed.name() == name ? themed : QIcon(":/tray.svg"), this);
    icon->setContextMenu(menu.get());
    icon->show();
    return {{"available", true}, {"level", "menu"}};
}

void Tray::replace(const QJsonObject &request)
{
    if (!icon)
        return;
    menu->clear();
    QHash<QString, QActionGroup *> groups;
    for (const QJsonValue item : request["items"].toArray()) {
        auto *action = new QAction(item["label"].toString().replace('&', "&&"), menu.get());
        action->setEnabled(item["enabled"].toBool(true));
        const auto group = item["group"].toString();
        if (!group.isEmpty()) {
            // 组随首项一起由 clear() 删除。
            auto *&radio = groups[group];
            if (!radio)
                radio = new QActionGroup(action);
            radio->addAction(action);
            action->setCheckable(true);
            action->setChecked(item["checked"].toBool());
        }
        connect(action, &QAction::triggered, this, [this, id = item["id"].toString()] {
            emit eventReady({{"event", "click"}, {"id", id}});
        });
        menu->addAction(action);
    }
    icon->setToolTip(request["tooltip"].toString());
}
