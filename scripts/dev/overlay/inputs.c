// 无头 sway 无物理输入设备。创建键盘以接收真实的焦点事件，从 stdin 读取要点击的坐标。
#define _GNU_SOURCE
#include <linux/input-event-codes.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include "inputs.h"

static struct wl_seat *seat;
static struct zwlr_virtual_pointer_manager_v1 *pointers;
static struct zwp_virtual_keyboard_manager_v1 *keyboards;

static void added(void *data, struct wl_registry *registry, uint32_t name, const char *iface, uint32_t version)
{
    if (!strcmp(iface, "wl_seat"))
        seat = wl_registry_bind(registry, name, &wl_seat_interface, 1);
    if (!strcmp(iface, "zwlr_virtual_pointer_manager_v1"))
        pointers = wl_registry_bind(registry, name, &zwlr_virtual_pointer_manager_v1_interface, 1);
    if (!strcmp(iface, "zwp_virtual_keyboard_manager_v1"))
        keyboards = wl_registry_bind(registry, name, &zwp_virtual_keyboard_manager_v1_interface, 1);
}

static void removed(void *data, struct wl_registry *registry, uint32_t name) {}

int main(void)
{
    struct wl_display *display = wl_display_connect(NULL);
    if (!display)
        return 1;
    const struct wl_registry_listener listener = {added, removed};
    wl_registry_add_listener(wl_display_get_registry(display), &listener, NULL);
    wl_display_roundtrip(display);
    if (!seat || !keyboards || !pointers)
        return 1;

    struct zwp_virtual_keyboard_v1 *keyboard = zwp_virtual_keyboard_manager_v1_create_virtual_keyboard(keyboards, seat);
    const char map[] = "xkb_keymap { xkb_keycodes { include \"evdev\" }; xkb_types { include \"complete\" };"
                       " xkb_compatibility { include \"complete\" }; xkb_symbols { include \"pc+us\" }; };";
    int fd = memfd_create("test-keymap", MFD_CLOEXEC);
    if (write(fd, map, sizeof map) != sizeof map)
        return 1;
    zwp_virtual_keyboard_v1_keymap(keyboard, WL_KEYBOARD_KEYMAP_FORMAT_XKB_V1, fd, sizeof map);
    close(fd);
    struct zwlr_virtual_pointer_v1 *mouse = zwlr_virtual_pointer_manager_v1_create_virtual_pointer(pointers, seat);
    wl_display_roundtrip(display);
    unsigned x, y, time = 1;
    while (scanf("%u%u", &x, &y) == 2) {
        if (x == 0 && y == 0) {
            zwp_virtual_keyboard_v1_key(keyboard, time++, KEY_A, WL_KEYBOARD_KEY_STATE_PRESSED);
            zwp_virtual_keyboard_v1_key(keyboard, time++, KEY_A, WL_KEYBOARD_KEY_STATE_RELEASED);
            wl_display_roundtrip(display);
            continue;
        }
        zwlr_virtual_pointer_v1_motion_absolute(mouse, time++, x, y, 1280, 720);
        zwlr_virtual_pointer_v1_frame(mouse);
        wl_display_roundtrip(display);
        zwlr_virtual_pointer_v1_button(mouse, time++, BTN_LEFT, WL_POINTER_BUTTON_STATE_PRESSED);
        zwlr_virtual_pointer_v1_frame(mouse);
        zwlr_virtual_pointer_v1_button(mouse, time++, BTN_LEFT, WL_POINTER_BUTTON_STATE_RELEASED);
        zwlr_virtual_pointer_v1_frame(mouse);
        wl_display_roundtrip(display);
    }
    wl_display_disconnect(display);
}
