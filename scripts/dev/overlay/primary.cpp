// 在独立客户端提供两种不同内容，验证小帮手读的是 primary。
#include <QClipboard>
#include <QGuiApplication>
#include <QTimer>
#include <cstdio>

int main(int argc, char **argv)
{
    QGuiApplication app(argc, argv);
    auto *clipboard = QGuiApplication::clipboard();
    clipboard->setText("普通剪贴板");
    clipboard->setText("选中的文字 👋", QClipboard::Selection);
    QTimer::singleShot(100, [] {
        puts("ready");
        fflush(stdout);
    });
    return app.exec();
}
