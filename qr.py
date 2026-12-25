"""Vẽ mã QR nhỏ (kiểu byte, mức sửa lỗi L, tối đa 134 ký tự): đủ cho link và mã 2 lớp."""
DATA = [19, 34, 55, 80, 108, 136]  # số byte dữ liệu của cỡ 1 đến 6
EC = [(7, 1), (10, 1), (15, 1), (20, 1), (26, 1), (18, 2)]  # (byte sửa lỗi mỗi khối, số khối)
FORMAT = "111011111000100"  # mức L, mặt nạ 0

EXP, LOG = [0] * 512, [0] * 256
x = 1
for i in range(255):
    EXP[i] = EXP[i + 255] = x
    LOG[x] = i
    x = x << 1 ^ (0x11D if x & 128 else 0)


def fix(data, n):
    """Byte sửa lỗi Reed-Solomon."""
    gen = [1]
    for i in range(n):
        gen = [a ^ b for a, b in zip([*gen, 0], [0, *(EXP[LOG[g] + i] if g else 0 for g in gen)])]
    rest = [*data, *[0] * n]
    for i in range(len(data)):
        if lead := rest[i]:
            for j, g in enumerate(gen):
                rest[i + j] ^= EXP[LOG[g] + LOG[lead]] if g else 0
    return rest[-n:]


def qr(text):
    """Trả về các hàng "0101...", 1 là ô đen."""
    raw = text.encode()
    v = next((i for i, size in enumerate(DATA) if size >= len(raw) + 2), None)
    if v is None:
        raise ValueError("Chữ quá dài cho mã QR")
    bits = "0100" + f"{len(raw):08b}" + "".join(f"{b:08b}" for b in raw) + "0000"
    data = [int(bits[i:i + 8], 2) for i in range(0, len(bits), 8)]
    data += [0xEC, 0x11] * DATA[v]
    n, count = EC[v]
    each = DATA[v] // count
    blocks = [data[i * each:(i + 1) * each] for i in range(count)]
    stream = [b[i] for i in range(each) for b in blocks] + [e[i] for i in range(n) for e in [fix(b, n) for b in blocks]]
    todo = iter("".join(f"{b:08b}" for b in stream))

    size = 21 + 4 * v
    m = [[None] * size for _ in range(size)]
    for top, left in ((0, 0), (0, size - 7), (size - 7, 0)):
        for r in range(-1, 8):
            for c in range(-1, 8):
                if 0 <= top + r < size and 0 <= left + c < size:
                    m[top + r][left + c] = int(max(abs(r - 3), abs(c - 3)) in (0, 1, 3))
    if v:
        for r in range(-2, 3):
            for c in range(-2, 3):
                m[size - 7 + r][size - 7 + c] = int(max(abs(r), abs(c)) != 1)
    for i in range(8, size - 8):
        m[6][i] = m[i][6] = 1 - i % 2
    m[size - 8][8] = 1
    near = [(8, c) for c in (0, 1, 2, 3, 4, 5, 7, 8)] + [(r, 8) for r in (7, 5, 4, 3, 2, 1, 0)]
    far = [(size - 1 - i, 8) for i in range(7)] + [(8, size - 8 + i) for i in range(8)]
    for bit, a, b in zip(FORMAT, near, far):
        m[a[0]][a[1]] = m[b[0]][b[1]] = int(bit)
    up = True
    for right in (c for c in range(size - 1, 0, -2)):
        right -= right <= 6  # bỏ qua cột định thời
        for r in range(size - 1, -1, -1) if up else range(size):
            for c in (right, right - 1):
                if m[r][c] is None:
                    m[r][c] = int(next(todo, "0")) ^ (r + c + 1) % 2
        up = not up
    return ["".join(map(str, row)) for row in m]
