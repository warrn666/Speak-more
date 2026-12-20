#pragma once

#include <QDBusConnection>
#include <QJsonArray>
#include <QJsonObject>
#include <QTimer>

class Shortcuts : public QObject
{
    Q_OBJECT
public:
    Shortcuts();
    ~Shortcuts() override;
    void open();
    void bind(const QJsonArray &bindings);
    void configure(qint64 id);

signals:
    void ready(bool available);
    void eventReady(const QJsonObject &event);

private slots:
    void response(uint code, const QVariantMap &results);
    void failed();
    void activated(const QDBusMessage &message);
    void changed(const QDBusMessage &message);

private:
    using Entries = QList<QPair<QString, QVariantMap>>;
    void request(const QString &name, QVariantList arguments, QVariantMap options = {});
    void report(const Entries &entries);
    void close();

    QDBusConnection bus = QDBusConnection::sessionBus();
    QTimer timeout;
    QString session;
    QString pending;
    QString method;
    Entries actions;
    uint version = 0;
    bool attempted = false;
};
