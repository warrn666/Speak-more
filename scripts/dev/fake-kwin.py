"""独立会话总线中的 KWin 脚本接口。由 Node 在两个虚拟窗口上执行收到的脚本。"""
import json
import subprocess
from gi.repository import Gio, GLib

bus = Gio.bus_get_sync(Gio.BusType.SESSION)
runner = subprocess.Popen(["node", "scripts/dev/kwin-workspace.mjs"], text=True,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE)
scripts = {}


def call(connection, sender, path, interface, method, args, invocation):
    if method == "loadScript":
        file, plugin = args.unpack()
        with open(file, encoding="utf-8") as source:
            scripts[plugin] = source.read()
        invocation.return_value(GLib.Variant("(i)", (5,)))
    elif method == "unloadScript":
        removed = scripts.pop(args.unpack()[0], None)
        invocation.return_value(GLib.Variant("(b)", (removed is not None,)))
    elif method == "run":
        print(json.dumps(next(iter(scripts.values()))), file=runner.stdin, flush=True)
        service, obj, iface, name, *params = json.loads(runner.stdout.readline())
        connection.call(service, obj, iface, name, GLib.Variant("(" + "s" * len(params) + ")", tuple(params)),
                        None, Gio.DBusCallFlags.NONE, 1000, None, None)
        invocation.return_value(None)


def register(path, name, methods):
    xml = f'<node><interface name="org.kde.kwin.{name}">{methods}</interface></node>'
    info = Gio.DBusNodeInfo.new_for_xml(xml)
    add = getattr(bus, "register_object_with_closures2", bus.register_object)
    add(path, info.interfaces[0], call, None, None)


register("/Scripting", "Scripting", """
<method name="loadScript"><arg type="s"/><arg type="s"/><arg type="i" direction="out"/></method>
<method name="unloadScript"><arg type="s"/><arg type="b" direction="out"/></method>""")
register("/Scripting/Script5", "Script", '<method name="run"/>')
Gio.bus_own_name_on_connection(bus, "org.kde.KWin", Gio.BusNameOwnerFlags.NONE, None, None)
GLib.MainLoop().run()
