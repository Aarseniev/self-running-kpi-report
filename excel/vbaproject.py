"""Builds xl/vbaProject.bin from the .bas files, so the macros can be read, compared and tested as plain text.
Written after the public Microsoft documents MS-OVBA (macro storage) and MS-CFB (the container around it)."""
import struct

u16, u32 = (lambda n: struct.pack("<H", n)), (lambda n: struct.pack("<I", n))


def compress(data: bytes) -> bytes:
    """MS-OVBA 2.4.1: chunks of 4096 bytes, repeated text is replaced by a reference to the earlier place."""
    out = bytearray(b"\x01")
    for start in range(0, len(data), 4096):
        chunk, body, at = data[start:start + 4096], bytearray(), 0
        while at < len(chunk):
            flags, tokens = 0, bytearray()
            for bit in range(8):
                if at >= len(chunk):
                    break
                bits = max(4, (at - 1).bit_length()) if at else 4  # how many bits hold the distance depends on the position
                longest, best, where = min((0xFFFF >> bits) + 3, len(chunk) - at), 0, 0
                size = 3
                while size <= longest and (found := chunk.rfind(chunk[at:at + size], 0, at + size - 1)) >= 0:
                    best, where, size = size, found, size + 1
                if best:
                    flags |= 1 << bit
                    tokens += u16((at - where - 1) << (16 - bits) | (best - 3))
                    at += best
                else:
                    tokens.append(chunk[at])
                    at += 1
            body.append(flags)
            body += tokens
        if len(body) > 4096:
            out += u16(0x3FFF) + chunk.ljust(4096, b"\0")
        else:
            out += u16(0xB000 | (len(body) - 1)) + body
    return bytes(out)


def secret(data: bytes, key: int, seed: int) -> str:
    """MS-OVBA 2.4.3.2: the project is not protected, but the three fields must still be written in this form."""
    out = [seed, seed ^ 2, seed ^ key]
    plain, before, older = key, out[2], out[1]
    for b in [0] * ((seed & 6) // 2) + list(struct.pack("<I", len(data))) + list(data):
        code = b ^ ((older + plain) & 255)
        out.append(code)
        older, before, plain = before, code, b
    return bytes(out).hex().upper()


def container(tree: dict) -> bytes:
    """MS-CFB: a small file system in one file. tree: {name: bytes or {name: bytes}}."""
    entries, small, big = [], bytearray(), []

    def add(name, kind, data=b""):
        entries.append({"name": name, "kind": kind, "left": -1, "right": -1, "child": -1, "start": 0xFFFFFFFE, "size": 0, "data": data})
        return len(entries) - 1

    def fill(parent, items):
        made = []
        for name, value in items.items():
            i = add(name, 1 if isinstance(value, dict) else 2, b"" if isinstance(value, dict) else value)
            made.append(i)
            if isinstance(value, dict):
                fill(i, value)
        made.sort(key=lambda i: (len(entries[i]["name"]), entries[i]["name"].upper()))

        def middle(part):
            if not part:
                return -1
            m = len(part) // 2
            entries[part[m]]["left"], entries[part[m]]["right"] = middle(part[:m]), middle(part[m + 1:])
            return part[m]
        entries[parent]["child"] = middle(made)

    fill(add("Root Entry", 5), tree)
    mini_fat, fat, sectors = [], [], []

    def store(data):
        first, count = len(sectors), -(-len(data) // 512)
        for i in range(count):
            sectors.append(data[i * 512:i * 512 + 512].ljust(512, b"\0"))
            fat.append(first + i + 1 if i + 1 < count else 0xFFFFFFFE)
        return first if count else 0xFFFFFFFE

    for e in entries:
        if e["kind"] == 2 and e["data"]:
            e["size"] = len(e["data"])
            if e["size"] < 4096:
                e["start"], count = len(mini_fat), -(-e["size"] // 64)
                mini_fat += [e["start"] + i + 1 if i + 1 < count else 0xFFFFFFFE for i in range(count)]
                small += e["data"].ljust(count * 64, b"\0")
            else:
                big.append(e)
    for e in big:
        e["start"] = store(e["data"])
    entries[0]["start"], entries[0]["size"] = store(bytes(small)), len(small)
    mini_start = store(b"".join(u32(n) for n in mini_fat).ljust(-(-len(mini_fat) // 128) * 512, b"\xff"))
    folder = b""
    for e in entries:
        name = e["name"].encode("utf-16-le") + b"\0\0"
        folder += name.ljust(64, b"\0") + u16(len(name)) + bytes([e["kind"], 1]) + b"".join(struct.pack("<i", e[k]) for k in ("left", "right", "child"))
        folder += bytes(36) + u32(e["start"]) + struct.pack("<Q", e["size"])
    while len(folder) % 512:
        folder += bytes(64) + u16(0) + bytes([0, 0]) + b"\xff" * 12 + bytes(48)
    folder_start = store(folder)
    need = 1
    while need * 128 < len(sectors) + need:
        need += 1
    places = [len(sectors) + i for i in range(need)]
    fat += [0xFFFFFFFD] * need
    table = b"".join(u32(n) for n in fat).ljust(need * 512, b"\xff")
    head = bytes.fromhex("D0CF11E0A1B11AE1") + bytes(16) + u16(0x3E) + u16(3) + u16(0xFFFE) + u16(9) + u16(6) + bytes(6) + u32(0) + u32(need) + u32(folder_start) + u32(0) + u32(4096)
    head += u32(mini_start if mini_fat else 0xFFFFFFFE) + u32(-(-len(mini_fat) // 128)) + u32(0xFFFFFFFE) + u32(0)
    return head + b"".join(u32(n) for n in places).ljust(436, b"\xff") + b"".join(sectors) + table


def build(modules: dict[str, str], sheets: list[str]) -> bytes:
    """modules: {name: source}. sheets: the code names of the sheets, as in the workbook."""
    name = b"VBAProject"
    documents = {"ThisWorkbook": "19", **dict.fromkeys(sheets, "20")}
    source = {}
    for doc, number in documents.items():
        source[doc] = "\r\n".join([f'Attribute VB_Name = "{doc}"', f'Attribute VB_Base = "0{{000208{number}-0000-0000-C000-000000000046}}"', "Attribute VB_GlobalNameSpace = False", "Attribute VB_Creatable = False",
                                   "Attribute VB_PredeclaredId = True", "Attribute VB_Exposed = True", "Attribute VB_TemplateDerived = False", "Attribute VB_Customizable = True", ""])
    for module, text in modules.items():
        source[module] = f'Attribute VB_Name = "{module}"\r\n' + text.replace("\r\n", "\n").replace("\n", "\r\n")

    def text(code, value, code2=None):
        return u16(code) + u32(len(value)) + value + (u16(code2) + u32(len(value) * 2) + value.decode("cp1252").encode("utf-16-le") if code2 else b"")

    d = u16(1) + u32(4) + u32(3) + u16(2) + u32(4) + u32(0x409) + u16(0x14) + u32(4) + u32(0x409) + u16(3) + u32(2) + u16(1252) + text(4, name)
    d += text(5, b"", 0x40) + u16(6) + u32(0) + u16(0x3D) + u32(0) + u16(7) + u32(4) + u32(0) + u16(8) + u32(4) + u32(0) + u16(9) + u32(4) + u32(1) + u16(1) + text(0xC, b"", 0x3C)
    for ref, path in (("stdole", r"*\G{00020430-0000-0000-C000-000000000046}#2.0#0#C:\Windows\System32\stdole2.tlb#OLE Automation"),
                      ("Office", r"*\G{2DF8D04C-5BFA-101B-BDE5-00AA0044DE52}#2.0#0#C:\Program Files\Common Files\Microsoft Shared\OFFICE16\MSO.DLL#Microsoft Office 16.0 Object Library")):
        lib = path.encode("cp1252")
        d += text(0x16, ref.encode(), 0x3E) + u16(0xD) + u32(len(lib) + 10) + u32(len(lib)) + lib + u32(0) + u16(0)
    d += u16(0xF) + u32(2) + u16(len(source)) + u16(0x13) + u32(2) + u16(0xFFFF)
    for module in source:
        m = module.encode("cp1252")
        d += text(0x19, m) + u16(0x47) + u32(len(m) * 2) + module.encode("utf-16-le") + text(0x1A, m, 0x32) + text(0x1C, b"", 0x48) + u16(0x31) + u32(4) + u32(0) + u16(0x1E) + u32(4) + u32(0) + u16(0x2C) + u32(2) + u16(0xFFFF)
        d += u16(0x22 if module in documents else 0x21) + u32(0) + u16(0x2B) + u32(0)
    d += u16(0x10) + u32(0)
    uid = "{7C1B9A52-3D0E-4F7B-9E55-6A1D2B8C4F30}"
    key = sum(uid.encode()) & 255
    lines = [f'ID="{uid}"', *(f"Document={x}/&H00000000" for x in documents), *(f"Module={x}" for x in modules), 'Name="VBAProject"', 'HelpContextID="0"', 'VersionCompatible32="393222000"',
             f'CMG="{secret(bytes(4), key, 0x11)}"', f'DPB="{secret(bytes(1), key, 0x22)}"', f'GC="{secret(bytes([255]), key, 0x33)}"', "", "[Host Extender Info]", "&H00000001={3832D640-CF90-11CF-8E43-00A0C911005A};VBE;&H00000000", "", "[Workspace]",
             *(f"{x}=0, 0, 0, 0, C" for x in source), ""]
    words = b"".join(x.encode("cp1252") + b"\0" + x.encode("utf-16-le") + b"\0\0" for x in source) + b"\0\0"
    vba = {"_VBA_PROJECT": bytes.fromhex("CC61FFFF000000"), "dir": compress(d), **{m: compress(t.encode("cp1252")) for m, t in source.items()}}
    return container({"VBA": vba, "PROJECT": "\r\n".join(lines).encode("cp1252"), "PROJECTwm": words})
