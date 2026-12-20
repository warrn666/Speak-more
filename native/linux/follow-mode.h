#pragma once

#include <QJsonObject>
#include <QProcess>
#include <QTimer>

class FollowMode : public QObject
{
    Q_OBJECT
public:
    FollowMode();
    ~FollowMode() override;
    QJsonObject capability() const;
    void configure(bool enabled, int keyCode);

    bool holdKeys();
    void releaseKeys(bool restored);

signals:
    void held();
    void eventReady(const QJsonObject &event);

private:
    void stop();
    void status(const QString &reason);
    void receive();

    QProcess child;
    QTimer watchdog;
    bool stopping = false;
    QString failure;
};

int runKeyboard(int keyCode);
