"""Mốc giữ chỗ trong nội dung câu cô đã sửa (`content.edits`).

Nội dung sửa là chữ thuần: công thức có LaTeX ghi `$LaTeX$`, còn hình, bảng và công thức chỉ có ảnh ghi bằng mốc
`[[hình 1]]`, `[[bảng 1]]`, `[[công thức 2]]`. Số đếm riêng theo từng loại trên các khối của chính phần đó (thân câu
hoặc một phương án), kể cả công thức đã có LaTeX, nên không đổi khi công thức được bổ sung LaTeX. Mốc chỉ trỏ tới
khối có sẵn trong structure: ảnh học sinh tải vẫn chỉ lấy từ `paper_image_references`, không lấy từ chữ sửa.

Grammar phải khớp `frontend/src/components/exams/ExamQuestionText.tsx`.
"""

import re
import unicodedata

_ASSET_LABELS = {"image": "hình", "formula": "công thức", "table": "bảng"}
_ASSET_TOKEN = re.compile(r"\[\[(?:hình|công thức|bảng) \d{1,3}\]\]")
# Cùng cách tách với giao diện: mốc nằm trong `$...$` là chữ của công thức, không phải mốc.
_EDIT_PARTS = re.compile(r"(\$[^$]+\$|\[\[(?:hình|công thức|bảng) \d{1,3}\]\])")


def used_tokens(edit: str) -> set[str]:
    parts = _EDIT_PARTS.split(unicodedata.normalize("NFC", edit))
    return {part for part in parts[1::2] if not part.startswith("$")}


def asset_tokens(blocks: list[dict]) -> list[str | None]:
    """Mốc của từng khối theo thứ tự, None cho khối chữ."""
    counts = dict.fromkeys(_ASSET_LABELS, 0)
    tokens: list[str | None] = []
    for block in blocks:
        kind = block.get("kind")
        if kind not in _ASSET_LABELS:
            tokens.append(None)
            continue
        counts[kind] += 1
        tokens.append(f"[[{_ASSET_LABELS[kind]} {counts[kind]}]]")
    return tokens


def pin_edit_assets(content: dict) -> dict:
    """Giao diện duyệt đề đã làm việc này khi cô mở lại đề (restoreDocxReview); hàm này cho việc bổ sung LaTeX hàng
    loạt vào đề đã lưu ở phía máy chủ.

    Thêm mốc vào cuối các bản sửa cũ cho hình, bảng và công thức chưa có LaTeX mà chữ sửa chưa nhắc tới.

    Bản sửa cũ không ghi những khối này; giao diện hiện chúng sau phần chữ vì chưa có LaTeX. Gọi hàm này TRƯỚC khi
    bổ sung LaTeX cho công thức trong đề đã lưu: nếu không, công thức vừa có LaTeX bị coi như cô đã bỏ nó khỏi chữ
    và không hiện nữa. Mốc thêm ở cuối nên học sinh vẫn thấy đúng chỗ như trước. Trả bản sao, không sửa `content`.
    """
    edits = content.get("edits") or {}
    if not edits:
        return content
    pinned = dict(edits)
    for key, edit in edits.items():
        blocks = content.get("stem") if key == "stem" else (content.get("options") or {}).get(key)
        if not blocks or not isinstance(edit, str):
            continue
        used = used_tokens(edit)
        missing = [
            token for block, token in zip(blocks, asset_tokens(blocks), strict=True)
            if token and not block.get("latex") and token not in used
        ]
        if missing:
            pinned[key] = edit + "".join(missing)
    return {**content, "edits": pinned}


def edit_plain_text(edit: str) -> str:
    """Chữ của bản sửa bỏ mốc, dùng cho tiêu đề hoặc tìm kiếm."""
    return _ASSET_TOKEN.sub(" ", unicodedata.normalize("NFC", edit)).strip()
