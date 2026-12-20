#pragma once

#include <QJsonObject>
#include <QTimer>
#include <pipewire/pipewire.h>

class Recorder : public QObject
{
    Q_OBJECT
public:
    explicit Recorder(int fd);
    ~Recorder() override;
    bool available() const;
    void start(quint32 id);
    void stop(quint32 id, bool cancel);

signals:
    void eventReady(QJsonObject event);

private:
    void fail();
    void process();
    void frame(quint32 id, const void *data, quint32 size);

    const int output;
    pw_loop *loop = nullptr;
    pw_stream *stream = nullptr;
    pw_stream_events events{};
    QTimer watchdog;
    quint32 current = 0;
    bool started = false;
};
