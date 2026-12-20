"""从仓库根目录运行 python3 scripts/dev/overlay/test.py，可选参数为截图目录。"""
import io
import json
import os
import select
import shutil
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

if not shutil.which("sway"):
    print("跳过悬浮条端到端测试（未安装 sway）")
    sys.exit(0)

from PIL import Image, ImageChops
from settings import settings

here = Path(__file__).resolve().parent


@contextmanager
def running(*args, **options):
    with subprocess.Popen(args, **options) as process:
        try:
            yield process
        finally:
            process.terminate()
            process.wait(timeout=3)


def read(process):
    assert select.select([process.stdout], [], [], 3)[0], "等待小帮手事件超时"
    return json.loads(process.stdout.readline())


def send(helper, state, **fields):
    data = json.dumps(dict(cmd="bar", state=state, **fields)) + "\n"
    helper.stdin.write(data.encode())


def shot(name=None):
    time.sleep(.15)
    data = subprocess.check_output(["grim", "-"])
    if name and len(sys.argv) > 1:
        folder = Path(sys.argv[1])
        folder.mkdir(parents=True, exist_ok=True)
        (folder / (name + ".png")).write_bytes(data)
    return Image.open(io.BytesIO(data)).convert("RGB")


def check(helper, log, inputs, scheme):
    def click(x, y):
        inputs.stdin.write(f"{x} {y}\n".encode())
        inputs.stdin.flush()
        time.sleep(.1)

    for _ in range(50):
        if "FOCUS-IN" in log.read_text():
            break
        time.sleep(.05)
    assert "FOCUS-IN" in log.read_text(), log.read_text()
    background = shot()
    click(380, 400)
    assert "click" in log.read_text(), log.read_text()
    assert background.getpixel((640, 672)) == (51, 102, 153)
    send(helper, "starting", message="默认场景")
    starting = shot()
    click(700, 672)
    assert not select.select([helper.stdout], [], [], .1)[0], "开麦时不能确认"
    send(helper, "recording", message="默认场景")
    image = shot()
    bounds = ImageChops.difference(image, background).getbbox()
    assert bounds and bounds[0] + bounds[2] == 1280 and bounds[3] == 692, bounds
    assert image.getpixel((640, 687)) != (51, 102, 153)
    # 只比较声波区和上方的场景提示，避开按钮。
    wave = (602, 660, 678, 684)
    hint = (432, 612, 848, 646)
    assert ImageChops.difference(starting, image).crop(hint).getbbox()
    helper.stdin.write(b'{"cmd":"level","value":0.65}\n')
    recording = shot("recording")
    assert ImageChops.difference(recording, image).crop(wave).getbbox(), "音量未反映在声波上"
    scheme(1)
    dark = shot("dark")
    assert dark.getpixel((640, 687))[0] < 50, "未即时切到深色"
    scheme(2)
    assert shot().getpixel((640, 687))[0] > 220, "未即时切回浅色"
    send(helper, "recording", message="已切换至 会议")
    switched = shot("switch-recording")
    assert ImageChops.difference(switched, recording).crop(hint).getbbox(), "场景未更新"
    click(0, 0)  # 给当前焦点窗口发 A
    for x, action in [(700, "confirm"), (580, "cancel")]:
        click(x, 672)
        assert read(helper) == {"event": "click", "id": action}
    click(640, 672)  # 条内的非按钮区域也不透传
    for x, y in [(485, 670), (562, 654), (718, 654), (640, 649), (790, 670)]:
        assert image.getpixel((x, y)) == background.getpixel((x, y))
        click(x, y)
        assert f"click {x} {y}" in log.read_text(), log.read_text()
    assert log.read_text().count("click") == 6, log.read_text()
    send(helper, "finishing", message="会议")
    finishing = shot("finishing")
    assert ImageChops.difference(finishing, background).crop(hint).getbbox()
    send(helper, "done")
    done = shot("done")
    assert ImageChops.difference(finishing, done).crop(wave).getbbox()
    send(helper, "done", message="已切换至 会议")
    assert ImageChops.difference(shot("switched"), done).getbbox()
    send(helper, "idle")
    assert not ImageChops.difference(shot(), background).getbbox()
    click(0, 0)
    assert log.read_text().count("KEY 65") == 2, log.read_text()
    send(helper, "error", message="没写成，录音已保留，可在最近听写里重试")
    error = shot("error")
    assert ImageChops.difference(error, background).getbbox()[0] < 510
    send(helper, "notice", message="听写热键未绑定，请前往系统设置修改", action="configureShortcuts")
    shot("notice")
    click(525, 672)  # 比录音条宽，输入区域也要跟着变
    assert read(helper) == {"event": "click", "id": "configureShortcuts"}
    assert not ImageChops.difference(shot(), background).getbbox()
    for x, action in [(578, "add"), (640, "record"), (702, "ignore")]:
        send(helper, "correction", misheard="开文", standard="KWin")
        pair = shot("correction" if action == "add" else None)
        assert ImageChops.difference(pair, background).crop(hint).getbbox()
        click(x, 672)
        assert read(helper) == {"event": "click", "id": action}
        assert not ImageChops.difference(shot(), background).getbbox()
    send(helper, "correction", misheard="开文", standard="KWin", timeoutMs=300)
    assert read(helper) == {"event": "click", "id": "record", "timeout": True}
    assert not ImageChops.difference(shot(), background).getbbox()
    send(helper, "correction", misheard="开文", standard="KWin", timeoutMs=200)
    send(helper, "idle")
    assert not select.select([helper.stdout], [], [], .4)[0], "已替换的纠错仍触发了超时"
    assert "FOCUS-OUT" not in log.read_text(), log.read_text()
    print("通过：底边居中、状态与声波、配色切换、输入透传、焦点、按钮和纠错超时")


def run(home, scheme):
    for mode, target in [("client-header", "inputs.h"), ("private-code", "protocol.c")]:
        subprocess.run(["wayland-scanner", mode, here / "inputs.xml", home / target], check=True)
    subprocess.run(["cc", "-Wall", "-I", home, here / "inputs.c", home / "protocol.c",
                    "-lwayland-client", "-o", home / "inputs"], check=True)
    qt = subprocess.check_output(["pkg-config", "--cflags", "--libs", "Qt6Gui"], text=True).split()
    subprocess.run(["c++", "-Wall", here / "primary.cpp", "-o", home / "primary", *qt], check=True)
    config = home / "sway.conf"
    config.write_text("xwayland disable\nswaybg_command -\noutput HEADLESS-1 resolution 1280x720 scale 1\ndefault_border none\n")
    os.environ.update(HOME=str(home), XDG_RUNTIME_DIR=str(home),
                      PIPEWIRE_REMOTE="/dev/null",
                      WLR_BACKENDS="headless", WLR_RENDERER="pixman", WLR_LIBINPUT_NO_DEVICES="1",
                      QT_QPA_PLATFORM="wayland")
    with running("sway", "-c", config) as sway:
        for _ in range(100):
            sockets = [p for p in home.glob("wayland-*") if p.is_socket()]
            if sockets:
                break
            assert sway.poll() is None
            time.sleep(.05)
        assert sockets, "sway 未创建 Wayland 套接字"
        os.environ["WAYLAND_DISPLAY"] = sockets[0].name
        log = home / "focus.log"
        with (running(home / "inputs", stdin=subprocess.PIPE) as inputs,
              log.open("wb") as output,
              running("/usr/lib64/qt6/bin/qml", here / "Catcher.qml", stderr=output,
                      env=dict(os.environ, QT_QUICK_BACKEND="software", QT_FORCE_STDERR_LOGGING="1")),
              running("build/key-helper", env=dict(os.environ, QT_QPA_PLATFORMTHEME="xdgdesktopportal"),
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0) as helper):
            ready = read(helper)
            assert ready["event"] == "ready"
            bar = ready["capabilities"]["bar"]
            assert bar == {"available": True, "level": "overlay", "reason": "active_screen_unconfirmed"}, bar
            with running(home / "primary", env=dict(os.environ, QT_WAYLAND_USE_DATA_CONTROL="1"),
                         stdout=subprocess.PIPE) as owner:
                assert owner.stdout.readline() == b"ready\n"
                helper.stdin.write(b'{"cmd":"selection","id":16}\n')
                result = read(helper)
                assert result == {"event": "selection", "id": 16, "text": "选中的文字 👋", "via": "primary"}, result
                assert ready["capabilities"]["selection"] == {"available": True, "level": "primary"}
                print("通过：无焦点读取 Wayland primary 选区")
            check(helper, log, inputs, scheme)
            helper.stdin.close()
            assert helper.wait(timeout=3) == 0


with tempfile.TemporaryDirectory() as directory, settings() as (scheme, address):
    os.environ["DBUS_SESSION_BUS_ADDRESS"] = address
    run(Path(directory), scheme)
