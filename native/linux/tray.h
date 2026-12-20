#pragma once

#include <QJsonObject>
#include <QMenu>
#include <QSystemTrayIcon>
#include <memory>

class Tray : public QObject
{
    Q_OBJECT
public:
    QJsonObject initialize();
    void replace(const QJsonObject &request);

signals:
    void eventReady(const QJsonObject &event);

private:
    std::unique_ptr<QMenu> menu;
    QSystemTrayIcon *icon = nullptr;
};
