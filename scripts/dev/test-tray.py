"""在 test-linux.mjs 的私有总线上扮演桌面，通过小帮手协议和 D-Bus 验收。"""
import json
import os
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
from threading import Thread

from gi.repository import Gio, GLib

watcher = "org.kde.StatusNotifierWatcher"
# 只从测试目录取图标，不受本机安装的 RPM 影响。
data = TemporaryDirectory()
os.environ["XDG_DATA_HOME"] = os.environ["XDG_DATA_DIRS"] = data.name
host = False
items = Queue()
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
register = getattr(bus, "register_object_with_closures2", bus.register_object)


def call(service, path, interface, method, args):
    return bus.call_sync(service, path, interface, method, args, None,
                         Gio.DBusCallFlags.NONE, 2000, None).unpack()


def own(service):
    assert call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
                "RequestName", GLib.Variant("(su)", (service, 0))) == (1,)


def register_item(bus, sender, path, interface, method, args, invocation):
    name, = args.unpack()
    items.put((sender, name) if name.startswith("/") else (name, "/StatusNotifierItem"))
    invocation.return_value(None)


info = Gio.DBusNodeInfo.new_for_xml(f"""
<node><interface name="{watcher}">
  <property name="IsStatusNotifierHostRegistered" type="b" access="read"/>
  <method name="RegisterStatusNotifierItem"><arg type="s"/></method>
</interface></node>
""")
register("/StatusNotifierWatcher", info.interfaces[0], register_item,
         lambda *_: GLib.Variant("b", host), None)
own(watcher)
Thread(target=GLib.MainLoop().run, daemon=True).start()


@contextmanager
def start():
    with subprocess.Popen([sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as helper:
        event = json.loads(helper.stdout.readline())
        assert event["event"] == "ready", event
        yield helper, event["capabilities"]
        remaining, _ = helper.communicate(timeout=2)
        assert helper.returncode == 0 and not remaining, (helper.returncode, remaining)


with start() as (helper, report):
    tray = report["tray"]
    assert tray == {"available": False, "level": "none", "reason": "no_tray_host"}, tray
    assert report["notifications"] == {"available": False, "level": "none", "reason": "no_notification_service"}


def send(helper, **command):
    print(json.dumps(command), file=helper.stdin, flush=True)


def tray_properties():
    props, = call(service, path, "org.freedesktop.DBus.Properties", "GetAll",
                  GLib.Variant("(s)", ("org.kde.StatusNotifierItem",)))
    return props


def layout(helper, tooltip, entries):
    send(helper, cmd="tray", tooltip=tooltip, items=entries)
    # 等后续命令的回执，确保小帮手已替换菜单。
    send(helper, cmd="bind", bindings=[])
    assert json.loads(helper.stdout.readline())["event"] == "bound"
    props = tray_properties()
    assert tooltip in props["ToolTip"][2:], props["ToolTip"][2:]
    assert props["Title"] == "SpeakMore", props["Title"]
    menu = props["Menu"]
    _, root = call(service, menu, "com.canonical.dbusmenu", "GetLayout",
                   GLib.Variant("(iias)", (0, -1, [])))
    assert [item[1]["label"] for item in root[2]] == [entry["label"] for entry in entries], root
    return menu, root[2]


host = True
app_id = "io.github.warrn666.VoiceInput"
assets = Path(__file__).resolve().parents[2] / "assets"
theme = Path(data.name) / "icons/hicolor"
apps = theme / "scalable/apps"
apps.mkdir(parents=True)
(theme / "index.theme").write_text("""[Icon Theme]
Name=Hicolor
Directories=scalable/apps

[scalable/apps]
Size=24
Type=Scalable
MinSize=16
MaxSize=512
""")
(apps / f"{app_id}.svg").symlink_to(assets / "icon.svg")
with start() as (helper, report):
    service, path = items.get(timeout=2)
    # 只安装了彩色应用图标时，面板收到内置的单色图像（D-Bus 字节序为 ARGB）。
    props = tray_properties()
    assert not props["IconName"], props["IconName"]
    pixmaps = props["IconPixmap"]
    assert pixmaps
    for width, height, argb in pixmaps:
        assert len(argb) == width * height * 4
        assert any(argb[::4]) and argb[1::4] == argb[2::4] == argb[3::4]


symbolic = f"{app_id}-symbolic"
(apps / f"{symbolic}.svg").symlink_to(assets / "tray.svg")

with start() as (helper, report):
    tray = report["tray"]
    assert tray == {"available": True, "level": "menu"}, tray
    service, path = items.get(timeout=2)
    name = tray_properties()["IconName"]
    assert name == symbolic, name
    entries = [
        dict(id="toggle", label="听写", enabled=False),
        dict(id="scene:a", label="默认场景", group="scene", checked=True),
        dict(id="scene:b", label="会议", group="scene", checked=False),
        dict(id="quit", label="退出"),
    ]
    menu, rows = layout(helper, "当前场景：默认场景", entries)
    assert rows[0][1]["enabled"] is False
    assert all(row[1]["toggle-type"] == "radio" for row in rows[1:3])
    assert [row[1]["toggle-state"] for row in rows[1:3]] == [1, 0], rows
    # 先尝试禁用项，再选择会议。只接受后者的回报。
    for row in (rows[0], rows[2]):
        call(service, menu, "com.canonical.dbusmenu", "Event",
             GLib.Variant("(isvu)", (row[0], "clicked", GLib.Variant("i", 0), 0)))
    assert json.loads(helper.stdout.readline()) == {"event": "click", "id": "scene:b"}
    _, rows = layout(helper, "当前场景：会议", [dict(entries[2], checked=True), entries[3]])
    assert rows[0][1]["toggle-state"] == 1


notifications = "org.freedesktop.Notifications"
notification_path = "/org/freedesktop/Notifications"
messages = Queue()
ids = iter([81, 82, 83])


def notify(bus, sender, path, interface, method, args, invocation):
    if method == "GetCapabilities":
        return invocation.return_value(GLib.Variant("(as)", (["body", "actions"],)))
    invocation.return_value(GLib.Variant("(u)", (next(ids),)))
    messages.put(args.unpack())


info = Gio.DBusNodeInfo.new_for_xml(f"""
<node><interface name="{notifications}">
  <method name="GetCapabilities"><arg type="as" direction="out"/></method>
  <method name="Notify">
    <arg type="s"/><arg type="u"/><arg type="s"/><arg type="s"/><arg type="s"/>
    <arg type="as"/><arg type="a{{sv}}"/><arg type="i"/><arg type="u" direction="out"/>
  </method>
</interface></node>
""")
register(notification_path, info.interfaces[0], notify, None, None)
own(notifications)
host = False
with start() as (helper, report):
    capability = report["notifications"]
    assert capability == {"available": True, "level": "system"}, capability
    send(helper, cmd="notify", message="文字已复制，请手动粘贴")
    app, _, icon, title, body, actions, hints, _ = messages.get(timeout=2)
    assert app == "SpeakMore" and icon == app_id
    assert hints["desktop-entry"] == icon
    assert title == "SpeakMore" and body == "文字已复制，请手动粘贴" and not actions
    for action in ["configureShortcuts", "open-settings"]:
        send(helper, cmd="notify", message="请打开设置", action=action)
        actions = messages.get(timeout=2)[5]
        assert len(actions) == 2 and actions[0] == "default" and actions[1], actions

    # 已关闭的通知和无关动作不得触发操作，按通知编号回报对应的原始 id。
    bus.emit_signal(None, notification_path, notifications, "NotificationClosed", GLib.Variant("(uu)", (83, 2)))
    for number, action in [(83, "default"), (82, "unknown"), (82, "default")]:
        bus.emit_signal(None, notification_path, notifications, "ActionInvoked", GLib.Variant("(us)", (number, action)))
    assert json.loads(helper.stdout.readline()) == {"event": "click", "id": "configureShortcuts"}
