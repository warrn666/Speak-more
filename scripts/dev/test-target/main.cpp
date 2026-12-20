// 在隔离的 KWin 会话中用可模拟发送失败和确认超时的输入通道代替 libei。
#include "follow-mode.h"
#include "paste.h"
#include "target-window.h"

#include <QCoreApplication>
#include <QJsonDocument>
#include <QTextStream>

Paste::Paste(QClipboard *clipboard) : clipboard(clipboard) {}
Paste::~Paste() = default;

static bool acknowledged;

bool Paste::paste(const QString &mode, const QString &text, const std::function<bool()> &verify)
{
    // 直接写入只对第二个样本发出文字，但收不到确认。模拟粘贴总能得到确认。
    acknowledged = mode == "shortcut";
    if (mode == "direct")
        return text == "已发送";
    return acknowledged && verify && verify();
}

bool Paste::synchronize()
{
    return acknowledged;
}

int main(int argc, char **argv)
{
    QCoreApplication app(argc, argv);
    TargetWindow target;
    FollowMode follow;
    Paste paste(nullptr);
    if (!target.initialize())
        return 1;
    QTextStream input(stdin), output(stdout);
    output << R"({"capabilities":{"targetWindow":{"available":true,"level":"kwin"}}})" << Qt::endl;
    while (true) {
        const auto line = input.readLine();
        if (line.isNull())
            break;
        const auto request = QJsonDocument::fromJson(line.toUtf8()).object();
        const auto reply = request["cmd"] == "captureTarget"
            ? target.capture(request["id"].toInteger()) : target.write(request, paste, follow);
        output << QJsonDocument(reply).toJson(QJsonDocument::Compact) << Qt::endl;
    }
}
