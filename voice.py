"""Nghe hoặc đọc tiếng Việt, chạy trong môi trường Python riêng đã có sẵn model. media.py bật và nói chuyện qua stdin, stdout.

    python voice.py hear     nhận {"path": file, "lang": mã hoặc null, "times": ghi mốc giờ}  trả {"text": ...}
    python voice.py speak    nhận {"text":..., "voice":..., "out":...} trả {"ok": true}
"""
import json
import os
import sys

answer = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)  # thư viện hay in linh tinh ra stdout, đẩy hết sang stderr
sys.stdin.reconfigure(encoding="utf-8")


def reply(data):
    answer.write(json.dumps(data) + "\n")
    answer.flush()


def hearing():
    from faster_whisper import WhisperModel

    def small():
        return WhisperModel("small", device="cpu", compute_type="int8")
    try:
        model = [WhisperModel("large-v3", device="cuda", compute_type="float16")]
    except Exception:  # noqa: BLE001 - card đồ hoạ đang bận hoặc không có
        model = [small()]

    def run(job):
        def once():
            parts, _ = model[0].transcribe(job["path"], language=job.get("lang", "vi"), vad_filter=True, condition_on_previous_text=False)
            if not job.get("times"):
                return " ".join(p.text.strip() for p in parts)
            out, last = [], -60
            for p in parts:
                if p.start - last >= 60:
                    out.append(f"\n[{int(p.start) // 60}:{int(p.start) % 60:02}]")
                    last = p.start
                out.append(p.text.strip())
            return " ".join(out).strip()
        try:
            return {"text": once()}
        except RuntimeError:  # hết bộ nhớ card giữa chừng
            model[0] = small()
            return {"text": once()}
    return {}, run


def speaking():
    from vieneu import Vieneu
    tts = Vieneu()
    voices = [[id_, label.replace("⭐", "").replace("—", "-").strip()] for label, id_ in tts.list_preset_voices()]
    names = [v[0] for v in voices]

    def run(job):
        voice = job.get("voice")
        tts.save(tts.infer(job["text"], voice=voice if voice in names else "Hải Đăng"), job["out"])
        return {"ok": True}
    return {"voices": voices}, run


hello, work = {"hear": hearing, "speak": speaking}[sys.argv[1]]()
reply(hello)
for line in sys.stdin:
    try:
        reply(work(json.loads(line)))
    except Exception as e:  # noqa: BLE001 - một câu hỏng không được làm chết cả bộ giọng
        reply({"error": f"bộ giọng nói báo lỗi ({type(e).__name__})"})
