#pragma once

#include <QDBusConnection>
#include <QJsonObject>

class Notifications : public QObject
{
    Q_OBJECT
public:
    bool initialize();
    void show(const QJsonObject &request);

signals:
    void eventReady(const QJsonObject &event);

private slots:
    void invoked(uint id, const QString &key);
    void closed(uint id, uint reason);

private:
    QDBusConnection bus = QDBusConnection::sessionBus();
    QHash<uint, QString> actions;
    bool available = false;
};
