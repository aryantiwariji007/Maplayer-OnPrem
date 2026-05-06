import base64
import fitz  # PyMuPDF


def render_page_to_pdf_b64(pdf_bytes: bytes, page_num: int) -> str:
    """Extract a single page as a 1-page PDF and return base64-encoded bytes.

    page_num is 1-based. Sending a PDF (not PNG) to PrismAPI enables the full
    table OCR pipeline (wired/lineless engines) instead of vision-only extraction.
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    if page_num < 1 or page_num > doc.page_count:
        raise ValueError(f"Page {page_num} out of range (1–{doc.page_count})")
    out = fitz.open()
    out.insert_pdf(doc, from_page=page_num - 1, to_page=page_num - 1)
    return base64.b64encode(out.tobytes()).decode()


def get_page_count(pdf_bytes: bytes) -> int:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    return doc.page_count


def render_page_to_base64(pdf_bytes: bytes, page_num: int, dpi: int = 150) -> str:
    """Render a single PDF page to a base64-encoded PNG.

    page_num is 1-based (matches user expectation); fitz uses 0-based indexing.
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    if page_num < 1 or page_num > doc.page_count:
        raise ValueError(f"Page {page_num} out of range (1–{doc.page_count})")
    page = doc[page_num - 1]
    matrix = fitz.Matrix(dpi / 72, dpi / 72)
    pixmap = page.get_pixmap(matrix=matrix)
    return base64.b64encode(pixmap.tobytes("png")).decode()
