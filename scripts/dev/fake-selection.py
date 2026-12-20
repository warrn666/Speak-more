"""私有 AT-SPI 总线。只有焦点对象的选区应被读取。"""
from gi.repository import Gio, GLib

session = Gio.bus_get_sync(Gio.BusType.SESSION)
accessibility = Gio.TestDBus.new(Gio.TestDBusFlags.NONE)
accessibility.up()
flags = Gio.DBusConnectionFlags
bus = Gio.DBusConnection.new_for_address_sync(accessibility.get_bus_address(),
    flags.AUTHENTICATION_CLIENT | flags.MESSAGE_BUS_CONNECTION, None, None)
root = "/org/a11y/atspi/accessible/root"
tree = {root: ["/app"], "/app": ["/window"], "/window": ["/other", "/field"]}
# 窗口自身也有焦点，但只有内部文本框实现 Text。
states = {"/window": (1 << 1) + (1 << 12), "/field": 1 << 12}  # ACTIVE、FOCUSED


def call(connection, sender, path, interface, method, args, invocation):
    if method == "GetAddress":
        value = GLib.Variant("(s)", (accessibility.get_bus_address(),))
    elif method == "GetChildren":
        value = GLib.Variant("(a(so))", ([(bus.get_unique_name(), p) for p in tree.get(path, [])],))
    elif method == "GetState":
        value = GLib.Variant("(au)", ([states.get(path, 0), 0],))
    elif method == "GetNSelections":
        value = GLib.Variant("(i)", (1,))
    elif method == "GetSelection":
        assert args.unpack() == (0,)
        value = GLib.Variant("(ii)", (2, 6))
    elif method == "GetText":
        value = GLib.Variant("(s)", (("前缀选区👋字后缀" if path == "/field" else "错误")[slice(*args.unpack())],))
    invocation.return_value(value)


def register(connection, paths, interface, methods):
    xml = f'<node><interface name="{interface}">'
    for name, (inputs, outputs) in methods.items():
        xml += f'<method name="{name}">'
        xml += "".join(f'<arg type="{t}"/>' for t in inputs)
        xml += "".join(f'<arg type="{t}" direction="out"/>' for t in outputs)
        xml += '</method>'
    info = Gio.DBusNodeInfo.new_for_xml(xml + '</interface></node>')
    add = getattr(connection, "register_object_with_closures2", connection.register_object)
    for path in paths:
        add(path, info.interfaces[0], call, None, None)


register(session, ["/org/a11y/bus"], "org.a11y.Bus", {"GetAddress": ("", "s")})
register(bus, [*tree, "/other", "/field"], "org.a11y.atspi.Accessible",
         {"GetChildren": ("", ["a(so)"]), "GetState": ("", ["au"])})
register(bus, ["/other", "/field"], "org.a11y.atspi.Text",
         {"GetNSelections": ("", "i"), "GetSelection": ("i", "ii"), "GetText": ("ii", "s")})
Gio.bus_own_name_on_connection(bus, "org.a11y.atspi.Registry", Gio.BusNameOwnerFlags.NONE, None, None)
Gio.bus_own_name_on_connection(session, "org.a11y.Bus", Gio.BusNameOwnerFlags.NONE, None, None)
GLib.MainLoop().run()
