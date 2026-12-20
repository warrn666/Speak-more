#include <libsecret/secret.h>

#include "secrets.h"

#include <QCoreApplication>
#include <QTimer>
#include <functional>
#include <memory>
#include <utility>

namespace {
constexpr char providerAttribute[] = "provider";
constexpr SecretSchema schema = {
    SPEAKMORE_APP_ID ".ApiKey", SECRET_SCHEMA_NONE,
    {{providerAttribute, SECRET_SCHEMA_ATTRIBUTE_STRING}, {nullptr, SECRET_SCHEMA_ATTRIBUTE_STRING}}
};

// 超时从收件起算，包含排队时间。退出时也要取消等待解锁的请求。
void submit(QThreadPool &worker, int timeout, std::function<void(GCancellable *)> task)
{
    auto timer = new QTimer(&worker);
    timer->setSingleShot(true);
    auto token = std::shared_ptr<GCancellable>(g_cancellable_new(), g_object_unref);
    auto cancel = [token] { g_cancellable_cancel(token.get()); };
    timer->callOnTimeout(cancel);
    QObject::connect(qApp, &QCoreApplication::aboutToQuit, timer, cancel);
    timer->start(timeout);
    worker.start([timer, token, task = std::move(task)] {
        task(token.get());
        timer->deleteLater();
    });
}

SecretService *openKeychain(GCancellable *cancel, QString *probeFailure = nullptr)
{
    g_autoptr(GError) error = nullptr;
    g_autoptr(SecretService) service = secret_service_get_sync(SECRET_SERVICE_NONE, cancel, &error);
    if (!service)
        return nullptr;
    g_autoptr(SecretCollection) collection = secret_collection_for_alias_sync(
        service, SECRET_COLLECTION_DEFAULT, SECRET_COLLECTION_NONE, cancel, &error);
    if (!collection)
        return nullptr;
    if (secret_collection_get_locked(collection)) {
        // 只在启动探测时请求解锁，避免一轮 purge 弹出多次提示。
        if (!probeFailure)
            return nullptr;
        GList target{collection, nullptr, nullptr};
        if (secret_service_unlock_sync(service, &target, cancel, nullptr, &error) != 1) {
            *probeFailure = "locked";
            return nullptr;
        }
    }
    if (!secret_service_ensure_session_sync(service, cancel, &error))
        return nullptr;
    return g_steal_pointer(&service);
}

bool execute(const QJsonObject &request, QJsonObject &reply, GCancellable *cancel)
{
    const auto provider = request["provider"].toString().toUtf8();
    if (provider.isEmpty() || provider.contains('\0'))
        return false;
    g_autoptr(SecretService) service = openKeychain(cancel);
    if (!service)
        return false;
    g_autoptr(GHashTable) attributes = secret_attributes_build(
        &schema, providerAttribute, provider.constData(), nullptr);
    if (!attributes)
        return false;

    g_autoptr(GError) error = nullptr;
    const auto cmd = request["cmd"].toString();
    if (cmd == "secretSet") {
        const auto value = request["value"].toString().toUtf8();
        if (value.isEmpty() || value.contains('\0'))
            return false;
        g_autoptr(SecretValue) secret = secret_value_new(value.constData(), value.size(), "text/plain");
        const auto label = "SpeakMore — " + provider;
        return secret_service_store_sync(service, &schema, attributes, SECRET_COLLECTION_DEFAULT,
                                         label.constData(), secret, cancel, &error);
    }
    if (cmd == "secretDelete") {
        // 没有匹配条目时也会返回 false，协议将这种情况视为成功。
        secret_service_clear_sync(service, &schema, attributes, cancel, &error);
        return !error;
    }
    if (cmd == "secretGet") {
        g_autoptr(SecretValue) secret = secret_service_lookup_sync(service, &schema, attributes, cancel, &error);
        if (error)
            return false;
        if (!secret) {
            reply["value"] = QJsonValue::Null;
            return true;
        }
        const auto text = secret_value_get_text(secret);
        if (!text)
            return false;
        reply["value"] = QString::fromUtf8(text);
        return true;
    }
    return false;
}
}

Secrets::Secrets()
{
    // 按 stdin 顺序处理，耗时的钥匙串操作不占用 Qt 主线程。
    worker.setMaxThreadCount(1);
}

void Secrets::probe()
{
    submit(worker, 15000, [this](GCancellable *cancel) {
        QString failure = "no_secret_service";
        g_autoptr(SecretService) service = openKeychain(cancel, &failure);
        emit ready(service ? QString() : failure);
    });
}

void Secrets::handle(const QJsonObject &request)
{
    // Node 的请求超时为 3 秒。
    submit(worker, 2400, [this, request](GCancellable *cancel) {
        QJsonObject reply{{"event", "secret"}, {"id", request["id"]}};
        const bool ok = execute(request, reply, cancel);
        reply["ok"] = ok;
        if (!ok)
            reply["reason"] = "unavailable";
        emit eventReady(reply);
    });
}
