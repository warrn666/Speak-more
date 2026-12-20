#pragma once

#include <QJsonObject>
#include <QQuickView>
#include <QTimer>
#include <memory>

class Bar : public QObject
{
    Q_OBJECT
public:
    QJsonObject initialize();
    void handle(const QJsonObject &request);
    Q_INVOKABLE void click(const QString &id);

signals:
    void eventReady(const QJsonObject &event);

private:
    std::unique_ptr<QQuickView> view;
    QString state;
    QTimer linger;
    QTimer frame;
    double level = 0;
    QVariantList samples;
};
