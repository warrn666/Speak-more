#pragma once

#include <QDBusContext>
#include <QJsonObject>
#include <QObject>

class FollowMode;
class Paste;

class TargetWindow : public QObject, protected QDBusContext
{
    Q_OBJECT
    Q_CLASSINFO("D-Bus Interface", "io.github.warrn666.SpeakMore.Target")
public:
    bool initialize();
    QJsonObject capture(qint64 id);
    QJsonObject write(const QJsonObject &request, Paste &paste, FollowMode &follow);

public slots:
    void result(const QString &json);

signals:
    void received();

private:
    QJsonObject run(const QJsonObject &options = {});

    QString owner;
    QString window;
    QString token;
    QJsonObject response;
};
