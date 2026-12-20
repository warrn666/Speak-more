#include "follow-mode.h"

#include <QCoreApplication>
#include <QFile>
#include <QEventLoop>
#include <linux/input.h>
#include <unistd.h>

static bool rulesInstalled()
{
    return QFile::exists("/usr/lib/udev/rules.d/70-speakmore-follow-mode.rules");
}

QJsonObject FollowMode::capability() const
{
    if (access("/dev/uinput", R_OK | W_OK) == 0)
        return {{"available", true}};
    const bool missing = errno == ENOENT;
    const char *reason = missing ? "no_uinput" : "uinput_denied";
    return {{"available", false}, {"reason", rulesInstalled() ? reason : "rules_missing"}};
}

FollowMode::FollowMode()
{
    watchdog.setSingleShot(true);
    watchdog.setTimerType(Qt::PreciseTimer);
    connect(&watchdog, &QTimer::timeout, this, [this] {
        failure = "watchdog";
        child.kill();
    });
    connect(&child, &QProcess::readyReadStandardOutput, this, &FollowMode::receive);
    connect(&child, &QProcess::finished, this, [this] {
        watchdog.stop();
        if (!stopping)
            status(failure.isEmpty() ? "child_exit" : failure);
    });
    connect(&child, &QProcess::errorOccurred, this, [this](QProcess::ProcessError error) {
        if (error == QProcess::FailedToStart) {
            watchdog.stop();
            status("child_exit");
        }
    });
}

FollowMode::~FollowMode()
{
    stop();
}

void FollowMode::stop()
{
    watchdog.stop();
    if (child.state() == QProcess::NotRunning)
        return;
    stopping = true;
    child.closeWriteChannel();
    if (!child.waitForFinished(600)) {
        child.kill();
        child.waitForFinished();
    }
    stopping = false;
}

void FollowMode::status(const QString &reason)
{
    QJsonObject event{{"event", "followMode"}, {"active", reason == "active"}};
    if (!reason.isEmpty() && reason != "active")
        event["reason"] = reason;
    emit eventReady(event);
}

void FollowMode::configure(bool enabled, int keyCode)
{
    stop();
    if (!enabled)
        return status({});
    if (keyCode <= KEY_RESERVED || keyCode >= BTN_MISC || keyCode == KEY_SPACE)
        return status("invalid_key");
    const auto reason = capability()["reason"].toString();
    if (!reason.isEmpty())
        return status(reason);
    failure.clear();
    watchdog.start(1000);
    child.start(QCoreApplication::applicationFilePath(), {"--follow-mode", QString::number(keyCode)});
}

bool FollowMode::holdKeys()
{
    if (child.state() == QProcess::NotRunning)
        return true;
    // 启动中不能排队发送暂扣命令，否则超时后子进程才启动，会错过放行。
    if (child.state() == QProcess::Starting)
        return false;
    QEventLoop loop;
    bool confirmed = false;
    connect(this, &FollowMode::held, &loop, [&] {
        confirmed = true;
        loop.quit();
    });
    QTimer::singleShot(150, &loop, &QEventLoop::quit);
    child.write("H", 1);
    loop.exec();
    if (!confirmed)
        releaseKeys(true); // 没有确认就放弃切换。
    return confirmed;
}

void FollowMode::releaseKeys(bool restored)
{
    if (child.state() == QProcess::Running)
        child.write(restored ? "R" : "D", 1);
}

void FollowMode::receive()
{
    while (child.canReadLine()) {
        const auto line = child.readLine().trimmed();
        if (stopping)
            continue;
        if (line == "held") {
            emit held();
        } else if (line == "heartbeat") {
            watchdog.start(1000);
            child.write(".", 1);
        } else if (line == "dictate" || line == "correct" || line == "cancel") {
            for (bool down : {true, false})
                emit eventReady({{"event", "binding"}, {"action", QString::fromLatin1(line)},
                                 {"source", "follow"}, {"down", down}});
        } else if (line == "active" || line == "waiting_release" || line == "keyboard_denied"
                   || line == "no_keyboard" || line == "grab_failed") {
            status(line == "keyboard_denied" && !rulesInstalled() ? "rules_missing" : QString::fromLatin1(line));
        } else {
            failure = QString::fromLatin1(line);
        }
    }
}
