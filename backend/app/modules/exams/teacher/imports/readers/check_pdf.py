"""Open the actual pages in an isolated process before publishing a PDF."""
import math
import sys
from pathlib import Path

import pypdfium2 as pdfium


def page_count(path: Path) -> int:
    with pdfium.PdfDocument(path) as document:
        count = len(document)
        if not 1 <= count <= 200:
            raise ValueError("Expected 1 to 200 pages")
        for index in range(count):
            page = document[index]
            try:
                width, height = page.get_size()
                if not all(math.isfinite(n) and n > 0 for n in (width, height)):
                    raise ValueError("Invalid page size")
                bitmap = page.render(scale=min(1, 128 / max(width, height)))
                bitmap.close()
            finally:
                page.close()
        return count


if __name__ == "__main__":
    print(page_count(Path(sys.argv[1])))
