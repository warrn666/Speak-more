#include "bar.h"

#include <LayerShellQt/Window>
#include <QGuiApplication>
#include <QPainterPath>
#include <QQuickItem>
#include <wayland-client.h>

namespace {
struct Globals {
    bool layerShell = false;
    bool kwin = false;
};

// Window::get 只能说明 Qt 能创建接口，还要核实合成器公布的协议。
const wl_registry_listener listener = {
    [](void *data, wl_registry *, uint32_t, const char *name, uint32_t) {
        auto &globals = *static_cast<Globals *>(data);
        if (qstrcmp(name, "zwlr_layer_shell_v1") == 0)
            globals.layerShell = true;
        if (qstrcmp(name, "kde_output_order_v1") == 0)
            globals.kwin = true;
    },
    [](void *, wl_registry *, uint32_t) {}
};
}

QJsonObject Bar::initialize()
{
    auto unavailable = [](const QString &reason) {
        return QJsonObject{{"available", false}, {"level", "none"}, {"reason", reason}};
    };
    auto *app = qobject_cast<QGuiApplication *>(QCoreApplication::instance());
    auto *wayland = app ? app->nativeInterface<QNativeInterface::QWaylandApplication>() : nullptr;
    if (!wayland)
        return unavailable("no_wayland");

    Globals globals;
    auto *display = wayland->display();
    auto *registry = wl_display_get_registry(display);
    wl_registry_add_listener(registry, &listener, &globals);
    wl_display_roundtrip(display);
    wl_registry_destroy(registry);
    if (!globals.layerShell)
        return unavailable("no_layer_shell");

    auto window = std::make_unique<QQuickView>();
    window->setColor(Qt::transparent);
    window->setFlags(Qt::FramelessWindowHint | Qt::WindowDoesNotAcceptFocus);
    window->setInitialProperties({{"events", QVariant::fromValue(this)}});
    window->setSource(QUrl("qrc:/Bar.qml"));
    if (window->status() != QQuickView::Ready)
        return unavailable("qml_unavailable");
    using Layer = LayerShellQt::Window;
    auto *layer = Layer::get(window.get());
    if (!layer)
        return unavailable("no_layer_shell");
    layer->setLayer(Layer::LayerOverlay);
    layer->setAnchors(Layer::AnchorBottom);
    layer->setExclusiveZone(0);
    layer->setMargins(QMargins(0, 0, 0, 28));
    layer->setKeyboardInteractivity(Layer::KeyboardInteractivityNone);
    layer->setActivateOnShow(false);
    layer->setScope("speakmore-bar");
    view = std::move(window);
    connect(view.get(), &QWindow::visibleChanged, this, [this](bool visible) {
        if (!visible) {
            linger.stop();
            frame.stop();
        }
    });
    linger.setSingleShot(true);
    connect(&linger, &QTimer::timeout, this, [this] {
        view->hide();
        if (state == "correction")
            emit eventReady({{"event", "click"}, {"id", "record"}, {"timeout", true}});
    });
    // 每帧合并新音量，保留约 130 毫秒的波形。声波稳定后不再唤醒。
    frame.setInterval(33);
    frame.setTimerType(Qt::PreciseTimer);
    connect(&frame, &QTimer::timeout, this, [this] {
        samples.prepend(level);
        if (samples.size() > 5)
            samples.removeLast();
        view->rootObject()->setProperty("samples", samples);
        if (samples.count(level) == 5)
            frame.stop();
    });
    QJsonObject capability{{"available", true}, {"level", "overlay"}};
    // layer-shell 没有查询活动屏策略的接口。仅在已验证的 KWin 环境下预期跟随键盘焦点。
    if (!globals.kwin)
        capability["reason"] = "active_screen_unconfirmed";
    return capability;
}

void Bar::handle(const QJsonObject &request)
{
    if (!view)
        return;
    if (request["cmd"] == "level") {
        if (!view->isVisible() || state != "recording")
            return;
        const double next = qBound(0., request["value"].toDouble(), 1.);
        if (next != level) {
            level = next;
            if (!frame.isActive())
                frame.start();
        }
        return;
    }
    // 上次的完成或错误提示可能还没收起。新一轮开麦时重新交给合成器选屏。
    const auto next = request["state"].toString();
    if (next == "starting" && state != "starting" && state != "recording" && state != "finishing")
        view->hide();
    state = next;
    if (state != "recording") {
        frame.stop();
        level = 0;
        samples.clear();
        view->rootObject()->setProperty("samples", samples);
    }
    linger.stop();
    if (state == "notice" || state == "error")
        linger.start(4000);
    if (state == "correction") {
        const int timeout = request["timeoutMs"].toInt();
        linger.start(timeout > 0 ? timeout : 5000);
    }
    if (state == "idle")
        return view->hide();
    view->rootObject()->setProperty("command", request.toVariantMap());
    // 只让条本身接收输入。提示行、间隙和四个圆角外侧都应透传。
    QPainterPath shape;
    shape.addRoundedRect(view->rootObject()->property("inputRect").toRectF(), 20, 20);
    view->setMask(QRegion(shape.toFillPolygon().toPolygon()));
    if (!view->isVisible()) {
        LayerShellQt::Window::get(view.get())->setWantsToBeOnActiveScreen(true);
        view->show();
    }
}

void Bar::click(const QString &id)
{
    if (!view->isVisible())
        return;
    if (linger.isActive())
        view->hide();
    emit eventReady({{"event", "click"}, {"id", id}});
}
