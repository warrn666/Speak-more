#pragma once

#include <QMimeData>
#include <QPointer>
#include <QSocketNotifier>
#include <QTimer>
#include <libei.h>
#include <functional>
#include <memory>

class QClipboard;

class Paste : public QObject
{
    Q_OBJECT
public:
    explicit Paste(QClipboard *clipboard);
    ~Paste() override;
    void prepare() { reported = false; }
    void attach(int fd);
    void detach();
    bool copy(const QString &text);
    bool paste(const QString &mode, const QString &text, const std::function<bool()> &verify = {});
    bool synchronize();

signals:
    void ready(QString level);
    void pong(quint64 id);

private:
    void dispatch();
    void report();
    void restore();

    QClipboard *clipboard;
    QPointer<const QMimeData> temporary;
    std::unique_ptr<QMimeData> saved;
    QTimer restoreTimer;

    ei *senderContext = nullptr;
    ei_device *keyboard = nullptr;
    ei_device *direct = nullptr;
    quint32 sequence = 0;
    QSocketNotifier *notifier = nullptr;
    QTimer discovery;
    bool reported = false;
};
