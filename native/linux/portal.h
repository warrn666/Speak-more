#pragma once

#include <QDBusConnection>
#include <QTimer>

class Portal : public QObject
{
    Q_OBJECT
public:
    Portal();
    ~Portal() override;
    void open();

signals:
    void connected(int fd);
    void closed();

private slots:
    void response(uint code, const QVariantMap &results);
    void close();

private:
    void request(const QString &method, QVariantList arguments, QVariantMap options);
    QDBusConnection bus = QDBusConnection::sessionBus();
    QString session;
    QString pending;
    QString method;
    QTimer timeout;
};
