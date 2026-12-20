#pragma once

#include <QJsonObject>
#include <QThreadPool>

class Secrets : public QObject
{
    Q_OBJECT
public:
    Secrets();
    void probe();
    void handle(const QJsonObject &request);

signals:
    void ready(QString failure);
    void eventReady(QJsonObject event);

private:
    QThreadPool worker;
};
