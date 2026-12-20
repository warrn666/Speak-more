#pragma once

#include <QDBusConnection>
#include <QJsonObject>
#include <QThreadPool>

class QClipboard;

class Selection : public QObject
{
    Q_OBJECT
public:
    QJsonObject initialize(QClipboard *clipboard);
    void read(qint64 id);

signals:
    void eventReady(const QJsonObject &event);

private:
    void reply(qint64 id, const QString &text);
    QClipboard *primary = nullptr;
    QDBusConnection bus{"speakmore-atspi"};
    QThreadPool worker;
};
