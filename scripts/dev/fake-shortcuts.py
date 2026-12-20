"""在 test-linux.mjs 的私有总线上模拟 GlobalShortcuts，不接触桌面。"""
import json
import sys
from gi.repository import Gio, GLib

mode = sys.argv[1]
service = "org.freedesktop.portal.Desktop"
path = "/org/freedesktop/portal/desktop"
interface = "org.freedesktop.portal.GlobalShortcuts"
session = path + "/session/test/shortcuts"
info = Gio.DBusNodeInfo.new_for_xml(f"""
<node><interface name="{interface}">
  <property name="version" type="u" access="read"/>
  <method name="ConfigureShortcuts"><arg type="o"/><arg type="s"/><arg type="a{{sv}}"/></method>
  <method name="CreateSession"><arg type="a{{sv}}"/><arg type="o" direction="out"/></method>
  <method name="ListShortcuts"><arg type="o"/><arg type="a{{sv}}"/><arg type="o" direction="out"/></method>
  <method name="BindShortcuts"><arg type="o"/><arg type="a(sa{{sv}})"/><arg type="s"/><arg type="a{{sv}}"/><arg type="o" direction="out"/></method>
</interface>
<interface name="org.freedesktop.portal.RemoteDesktop">
  <method name="CreateSession"><arg type="a{{sv}}"/><arg type="o" direction="out"/></method>
</interface></node>
""")
shortcuts = [("dictate", {"trigger_description": GLib.Variant("s", "Meta+H")})] if mode in ("saved", "v1", "v2") else []


def call(bus, sender, _path, _interface, method, args, invocation):
    global shortcuts
    values = args.unpack()
    if method == "ConfigureShortcuts":
        if mode != "v2" or values != (session, "", {}):
            return invocation.return_dbus_error("org.freedesktop.portal.Error.NotAllowed", "Cannot configure")
        invocation.return_value(None)
        shortcuts = [("dictate", {"trigger_description": GLib.Variant("s", "Meta+K")})]
        bus.emit_signal(sender, path, interface, "ShortcutsChanged",
                        GLib.Variant("(oa(sa{sv}))", (session, shortcuts)))
        return
    handle = path + "/request/" + sender[1:].replace(".", "_") + "/" + values[-1]["handle_token"]
    if method != "CreateSession" and values[0] != session:
        invocation.return_dbus_error("org.freedesktop.portal.Error.InvalidArgument", "Wrong session")
        return
    invocation.return_value(GLib.Variant("(o)", (handle,)))
    code = 0
    if _interface != interface:
        # 同一服务还收到贴字模块的会话请求，本测试明确拒绝。
        code, results = 2, {}
    elif method == "CreateSession":
        results = {"session_handle": GLib.Variant("s", session)}
    elif method == "BindShortcuts":
        print(json.dumps({"bind": dict(values[1])}), flush=True)
        shortcuts = [("dictate", {"trigger_description": GLib.Variant("s", "Alt+D")}),
                     ("correct", {"trigger_description": GLib.Variant("s", "")})]
        results = {}
        if mode == "cancel":
            code, shortcuts = 1, []
    else:
        results = {"shortcuts": GLib.Variant("a(sa{sv})", shortcuts)}
    bus.emit_signal(sender, handle, "org.freedesktop.portal.Request", "Response",
                    GLib.Variant("(ua{sv})", (code, results)))

    if mode == "saved" and method == "ListShortcuts":
        for handle, signal, stamp in [("/other", "Activated", 50), (session, "Activated", 100),
                                      (session, "Deactivated", 2100)]:
            bus.emit_signal(sender, path, interface, signal, GLib.Variant("(osta{sv})", (handle, "dictate", stamp, {})))


bus = Gio.bus_get_sync(Gio.BusType.SESSION)
register = getattr(bus, "register_object_with_closures2", bus.register_object)
register(path, info.interfaces[0], call, lambda *_: GLib.Variant("u", 1 if mode == "v1" else 2), None)
register(path, info.interfaces[1], call, None, None)
close = Gio.DBusNodeInfo.new_for_xml("""
<node><interface name="org.freedesktop.portal.Session"><method name="Close"/></interface></node>
""")
register(session, close.interfaces[0], lambda *args: args[-1].return_value(None), None, None)
Gio.bus_own_name_on_connection(bus, service, Gio.BusNameOwnerFlags.NONE, None, None)
GLib.MainLoop().run()
