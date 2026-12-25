"""Hỏi Tèo từ cửa sổ dòng lệnh:   teo "câu hỏi"     hoặc gõ teo để chat qua lại. Tèo phải đang mở."""
import json
import os
import sys
import urllib.error
import urllib.request

URL = f"http://127.0.0.1:{os.environ.get('TEO_PORT') or 7788}/api/"


def call(path, body=None):
    return urllib.request.urlopen(urllib.request.Request(URL + path, None if body is None else json.dumps(body).encode(), {"X-Teo": "1"}), timeout=600)


def ask(chat, text):
    for line in call(f"chat/{chat}", {"text": text}):
        ev = json.loads(line)
        if "ask" in ev:
            a = ev["ask"]
            print(f"\n\n--- {a['title']} ---\n{a['detail']}\n{a['warn']}", file=sys.stderr)
            try:
                yes = sys.stdin.isatty() and input("Cho phép? (c = có, phím khác = không) ").strip().lower() == "c"
            except EOFError:
                yes = False
            call("approve", {"id": a["id"], "answer": "yes" if yes else "no"}).read()
        elif "step" in ev:
            print("\n" + ev["step"], file=sys.stderr)
        elif "error" in ev:
            sys.exit("Lỗi: " + ev["error"])
        elif "done" in ev:
            return ev["done"]
    return ""


def main():
    for s in (sys.stdin, sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8")
    text = " ".join(sys.argv[1:]).strip()
    if not text and not sys.stdin.isatty():
        sys.exit('Gõ kèm câu hỏi: teo "câu hỏi"')
    try:
        chat = json.load(call("chats", {"title": "Dòng lệnh"}))["id"]
        if text:
            return print(ask(chat, text))
        while line := input("\nBạn: ").strip():
            print("\nTèo: " + ask(chat, line))
    except (EOFError, KeyboardInterrupt):
        pass
    except urllib.error.URLError as e:
        sys.exit(f"Không gọi được Tèo, app đã mở chưa? ({e})")


if __name__ == "__main__":
    main()
