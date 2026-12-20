#include "recorder.h"

#include <QDeadlineTimer>
#include <QSocketNotifier>
#include <QtEndian>
#include <spa/param/audio/format-utils.h>
#include <unistd.h>

Recorder::Recorder(int fd) : output(fd)
{
    watchdog.setSingleShot(true);
    connect(&watchdog, &QTimer::timeout, this, &Recorder::fail);
    pw_init(nullptr, nullptr);
    if (fd < 0 || !(loop = pw_loop_new(nullptr)))
        return;
    pw_loop_enter(loop);
    events.version = PW_VERSION_STREAM_EVENTS;
    events.process = [](void *p) { static_cast<Recorder *>(p)->process(); };
    events.state_changed = [](void *p, pw_stream_state, pw_stream_state state, const char *) {
        auto self = static_cast<Recorder *>(p);
        if (state <= PW_STREAM_STATE_UNCONNECTED || (state == PW_STREAM_STATE_PAUSED && self->started))
            self->fail();
    };

    auto props = pw_properties_new(PW_KEY_MEDIA_TYPE, "Audio", PW_KEY_MEDIA_CATEGORY, "Capture",
                                   PW_KEY_MEDIA_ROLE, "Communication", nullptr);
    stream = pw_stream_new_simple(loop, "SpeakMore", props, &events, this);
    if (!stream)
        return;
    uint8_t storage[1024];
    spa_pod_builder builder = SPA_POD_BUILDER_INIT(storage, sizeof storage);
    spa_audio_info_raw info{};
    info.format = SPA_AUDIO_FORMAT_S16_LE;
    info.rate = 16000;
    info.channels = 1;
    info.position[0] = SPA_AUDIO_CHANNEL_MONO;
    const spa_pod *format = spa_format_audio_raw_build(&builder, SPA_PARAM_EnumFormat, &info);
    // 启动时预建流，空闲时保持 inactive。不开 RT_PROCESS，回调与 stdin 共用 Qt 线程。
    auto flags = pw_stream_flags(PW_STREAM_FLAG_AUTOCONNECT | PW_STREAM_FLAG_INACTIVE | PW_STREAM_FLAG_MAP_BUFFERS);
    if (pw_stream_connect(stream, PW_DIRECTION_INPUT, PW_ID_ANY, flags, &format, 1) < 0)
        return;
    QDeadlineTimer deadline(1500);
    while (pw_stream_get_state(stream, nullptr) == PW_STREAM_STATE_CONNECTING && !deadline.hasExpired())
        if (pw_loop_iterate(loop, deadline.remainingTime()) < 0)
            break;
    auto notifier = new QSocketNotifier(pw_loop_get_fd(loop), QSocketNotifier::Read, this);
    connect(notifier, &QSocketNotifier::activated, this, [this] { pw_loop_iterate(loop, 0); });
}

Recorder::~Recorder()
{
    current = 0;
    if (stream)
        pw_stream_destroy(stream);
    if (loop) {
        pw_loop_leave(loop);
        pw_loop_destroy(loop);
    }
    pw_deinit();
}

bool Recorder::available() const
{
    return stream && pw_stream_get_state(stream, nullptr) >= PW_STREAM_STATE_PAUSED;
}

void Recorder::start(quint32 id)
{
    if (current || !available()) {
        emit eventReady({{"event", "recordingError"}, {"id", qint64(id)}, {"message", "麦克风不可用"}});
        return;
    }
    current = id;
    started = false;
    watchdog.start(5000);
    if (pw_stream_set_active(stream, true) < 0)
        fail();
}

void Recorder::fail()
{
    if (!current)
        return;
    auto id = current;
    stop(id, true);
    emit eventReady({{"event", "recordingError"}, {"id", qint64(id)}, {"message", "麦克风已断开或没有数据"}});
}

void Recorder::stop(quint32 id, bool cancel)
{
    if (!current || id != current)
        return;
    if (!cancel) {
        process();
        if (!current)
            return;
    }
    current = 0;
    started = false;
    watchdog.stop();
    pw_stream_set_active(stream, false);
    pw_stream_flush(stream, false);
    if (!cancel)
        frame(id, nullptr, 0);
}

void Recorder::frame(quint32 id, const void *data, quint32 size)
{
    quint32 header[] = {qToLittleEndian(id), qToLittleEndian(size)};
    QByteArray bytes(reinterpret_cast<const char *>(header), sizeof header);
    if (size)
        bytes.append(static_cast<const char *>(data), size);
    for (qsizetype offset = 0; offset < bytes.size();) {
        auto n = write(output, bytes.constData() + offset, bytes.size() - offset);
        if (n < 0 && errno == EINTR)
            continue;
        if (n <= 0)
            _exit(1); // 帧边界已不可信，让 Node 重启并丢弃这一段。
        offset += n;
    }
}

void Recorder::process()
{
    while (auto buffer = pw_stream_dequeue_buffer(stream)) {
        auto &d = buffer->buffer->datas[0];
        const auto offset = d.chunk->offset;
        const auto size = d.chunk->size;
        if (current && size) {
            if (!d.data || offset >= d.maxsize || size > d.maxsize - offset || size % 2) {
                pw_stream_queue_buffer(stream, buffer);
                fail();
                return;
            }
            if (!started) {
                started = true;
                emit eventReady({{"event", "recording"}, {"id", qint64(current)}});
            }
            watchdog.start(2000);
            const auto samples = static_cast<const char *>(d.data) + offset;
            int peak = 0;
            for (quint32 i = 0; i < size; i += 2)
                peak = qMax(peak, qAbs(int(qFromLittleEndian<qint16>(samples + i))));
            for (quint32 i = 0; i < size;) {
                const auto length = qMin<quint32>(size - i, 65536u);
                frame(current, samples + i, length);
                i += length;
            }
            emit eventReady({{"event", "level"}, {"id", qint64(current)}, {"value", peak / 32768.0}});
        }
        pw_stream_queue_buffer(stream, buffer);
    }
}
