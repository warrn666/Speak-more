"""私有会话总线上的配色设置，模拟系统切换深浅色。"""
from contextlib import contextmanager
from threading import Thread

from gi.repository import Gio, GLib


@contextmanager
def settings():
    session = Gio.TestDBus.new(Gio.TestDBusFlags.NONE)
    session.up()
    flags = Gio.DBusConnectionFlags
    bus = Gio.DBusConnection.new_for_address_sync(session.get_bus_address(),
        flags.AUTHENTICATION_CLIENT | flags.MESSAGE_BUS_CONNECTION, None, None)
    path = "/org/freedesktop/portal/desktop"
    interface = "org.freedesktop.portal.Settings"
    namespace = "org.freedesktop.appearance"
    key = "color-scheme"
    value = GLib.Variant("u", 2)
    info = Gio.DBusNodeInfo.new_for_xml(f"""
        <node><interface name="{interface}">
          <method name="ReadAll"><arg type="as"/><arg type="a{{sa{{sv}}}}" direction="out"/></method>
        </interface></node>""")

    def read_all(_bus, _sender, _path, _interface, _method, _args, invocation):
        invocation.return_value(GLib.Variant("(a{sa{sv}})", ({namespace: {key: value}},)))

    def change(scheme):
        nonlocal value
        value = GLib.Variant("u", scheme)
        bus.emit_signal(None, path, interface, "SettingChanged", GLib.Variant("(ssv)", (namespace, key, value)))

    register = getattr(bus, "register_object_with_closures2", bus.register_object)
    obj = register(path, info.interfaces[0], read_all, None, None)
    owner = Gio.bus_own_name_on_connection(bus, "org.freedesktop.portal.Desktop", Gio.BusNameOwnerFlags.NONE, None, None)
    loop = GLib.MainLoop()
    thread = Thread(target=loop.run)
    thread.start()
    try:
        yield change, session.get_bus_address()
    finally:
        loop.quit()
        thread.join()
        Gio.bus_unown_name(owner)
        bus.unregister_object(obj)
        bus.close_sync(None)
        session.down()
