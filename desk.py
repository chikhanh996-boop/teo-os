"""Nhìn màn hình, bấm chuột, gõ phím. Chạy như một chương trình con cho từng thao tác: đưa JSON qua stdin"""
import base64
import ctypes
import io
import json
import sys
import time
from ctypes import wintypes
from pathlib import PureWindowsPath

user, kernel = ctypes.WinDLL("user32", use_last_error=True), ctypes.WinDLL("kernel32", use_last_error=True)
user.WindowFromPoint.argtypes, user.WindowFromPoint.restype = [wintypes.POINT], wintypes.HWND
user.GetAncestor.argtypes, user.GetAncestor.restype = [wintypes.HWND, wintypes.UINT], wintypes.HWND
user.GetForegroundWindow.restype = wintypes.HWND
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
kernel.OpenProcess.argtypes, kernel.OpenProcess.restype = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD], wintypes.HANDLE
kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]

WIDTH = 1366  # ảnh gửi AI thu về bề ngang này, toạ độ AI đưa cũng theo ảnh
# Tèo không được tự bấm nút Cho phép của mình, gõ lệnh vào cửa sổ dòng lệnh, hay đụng hộp mật khẩu của Windows.
NO_TOUCH = {"windowsterminal", "openconsole", "conhost", "cmd", "powershell", "powershell_ise", "pwsh", "wt", "mintty", "claude", "credentialuibroker", "consent", "regedit", "mmc", "taskmgr"}
NO_TYPE = {"explorer", "searchhost", "startmenuexperiencehost", "shellexperiencehost", "powertoys.powerlauncher"}  # gõ ở đây là chạy được lệnh
KEYS = {"enter": 13, "tab": 9, "esc": 27, "escape": 27, "space": 32, "backspace": 8, "delete": 46, "home": 36, "end": 35, "pageup": 33, "pagedown": 34, "left": 37, "up": 38, "right": 39,
        "down": 40, "ctrl": 17, "shift": 16, "alt": 18, **{f"f{i}": 111 + i for i in range(1, 13)}, **{c: ord(c.upper()) for c in "abcdefghijklmnopqrstuvwxyz0123456789"}}


class Key(ctypes.Structure):
    _fields_ = [("vk", wintypes.WORD), ("scan", wintypes.WORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]


class Mouse(ctypes.Structure):
    _fields_ = [("x", wintypes.LONG), ("y", wintypes.LONG), ("data", wintypes.DWORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]


class Either(ctypes.Union):
    _fields_ = [("key", Key), ("mouse", Mouse)]


class Input(ctypes.Structure):
    _fields_ = [("kind", wintypes.DWORD), ("u", Either)]


def send(*events):
    if user.SendInput(len(events), (Input * len(events))(*events), ctypes.sizeof(Input)) != len(events):
        raise ValueError("Windows chặn thao tác này (cửa sổ đang chạy quyền quản trị?)")


def key(vk=0, scan=0, flags=0):
    return Input(1, Either(key=Key(vk, scan, flags, 0, 0)))


def mouse(flags, data=0):
    return Input(0, Either(mouse=Mouse(0, 0, data & 0xFFFFFFFF, flags, 0, 0)))


def owner(hwnd):
    """(tên chương trình, tiêu đề) của cửa sổ."""
    hwnd = user.GetAncestor(hwnd, 2) or hwnd
    title, pid = ctypes.create_unicode_buffer(300), wintypes.DWORD()
    user.GetWindowTextW(hwnd, title, 300)
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    path, size, handle = ctypes.create_unicode_buffer(600), wintypes.DWORD(600), kernel.OpenProcess(0x1000, False, pid.value)
    if handle:
        kernel.QueryFullProcessImageNameW(handle, 0, path, ctypes.byref(size))
        kernel.CloseHandle(wintypes.HANDLE(handle))
    return PureWindowsPath(path.value).stem.lower(), title.value


def check(hwnd, typing=False):
    name, title = owner(hwnd)
    if not name or name in NO_TOUCH or "Tèo OS" in title or "Javis" in title or typing and name in NO_TYPE:
        raise ValueError(f"không được thao tác vào cửa sổ này ({title or name or 'không rõ'}), hãy để người dùng tự làm")


def main(a):
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
    wide, high = user.GetSystemMetrics(0), user.GetSystemMetrics(1)
    scale = max(1, wide / WIDTH)
    at = wintypes.POINT()
    user.GetCursorPos(ctypes.byref(at))
    do = a["do"]
    if do != "shot" and at.x < 3 and at.y < 3:
        raise ValueError("người dùng kéo chuột vào góc trên trái để dừng, hãy dừng hẳn")
    if do in ("click", "double", "right", "scroll"):
        spot = wintypes.POINT(round(float(a["x"]) * scale), round(float(a["y"]) * scale))
        if not (0 <= spot.x < wide and 0 <= spot.y < high):
            raise ValueError("toạ độ nằm ngoài màn hình")
        check(user.WindowFromPoint(spot))
        user.SetCursorPos(spot.x, spot.y)
        time.sleep(0.05)
        if do == "scroll":
            send(mouse(0x800, int(a.get("amount") or -3) * 120))
        else:
            for _ in range(2 if do == "double" else 1):
                send(mouse(8 if do == "right" else 2), mouse(16 if do == "right" else 4))
                time.sleep(0.06)
    elif do == "type":
        check(user.GetForegroundWindow(), True)
        for i, line in enumerate(str(a["text"])[:5000].split("\n")):
            if i:
                send(key(13), key(13, flags=2))
            raw = line.encode("utf-16-le")
            for j in range(0, len(raw), 2):
                unit = int.from_bytes(raw[j:j + 2], "little")
                send(key(scan=unit, flags=4), key(scan=unit, flags=6))
            time.sleep(0.02)
    elif do == "key":
        names = [k.strip() for k in str(a["keys"]).lower().split("+")]
        if not names or any(k not in KEYS for k in names):
            raise ValueError("phím không dùng được (không hỗ trợ phím Windows)")
        check(user.GetForegroundWindow(), True)
        send(*[key(KEYS[k]) for k in names], *[key(KEYS[k], flags=2) for k in reversed(names)])
    elif do != "shot":
        raise ValueError("computer chỉ có do: shot, click, double, right, scroll, type, key, open")
    time.sleep(0 if do == "shot" else 0.8)
    from PIL import ImageGrab
    image = ImageGrab.grab().convert("RGB")
    image.thumbnail((WIDTH, WIDTH))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=65)
    name, title = owner(user.GetForegroundWindow())
    return {"text": f"Ảnh màn hình {image.width}x{image.height}. Cửa sổ đang mở: {title} ({name})", "image": base64.b64encode(out.getvalue()).decode()}


if __name__ == "__main__":
    try:
        result = main(json.loads(sys.stdin.buffer.read()))
    except (ValueError, KeyError, TypeError, OSError) as e:
        result = {"error": str(e)}
    sys.stdout.buffer.write(json.dumps(result).encode())
