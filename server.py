"""Local HTTP entry point for the Utilities Intelligence workspace."""

import argparse
import json
import logging
import secrets
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import BoundedSemaphore, Lock
from urllib.parse import unquote, urlsplit

from analysis import MAX_UPLOAD, ValidationError, analyze, dataset_metadata, read_workbook
from reports import excel_report, pdf_report

ROOT = Path(__file__).resolve().parent
LOCAL_DEMO = ROOT / "data/demo.json"
DEMO = json.loads((LOCAL_DEMO if LOCAL_DEMO.is_file() else ROOT / "data/hosting-demo.json").read_text(encoding="utf-8"))
DATASETS = {}
DATA_LOCK = Lock()
WORK_SLOTS = BoundedSemaphore(3)
SESSION_SECONDS = 4 * 60 * 60
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
}


def get_dataset(token):
    if token == "demo":
        return DEMO
    with DATA_LOCK:
        entry = DATASETS.get(token)
        if entry and entry[0] > time.monotonic() - SESSION_SECONDS:
            return entry[1]
        DATASETS.pop(token, None)
    raise ValidationError("This upload session expired. Upload the workbook again to continue.")


def store_dataset(dataset):
    token = secrets.token_urlsafe(24)
    with DATA_LOCK:
        now = time.monotonic()
        for key in list(DATASETS):
            if DATASETS[key][0] <= now - SESSION_SECONDS:
                del DATASETS[key]
        if len(DATASETS) >= 24:
            del DATASETS[next(iter(DATASETS))]
        DATASETS[token] = (now, dataset)
    return token


class Handler(BaseHTTPRequestHandler):
    server_version = "UtilitiesIntelligence"
    timeout = 20

    def reply(self, status, body, mime, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def json(self, status, payload):
        self.reply(status, json.dumps(payload, allow_nan=False, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def allowed(self):
        port = self.server.server_port
        hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        return host in hosts and (origin is None or origin == f"http://{host}") and self.headers.get("Sec-Fetch-Site") != "cross-site"

    def do_GET(self):
        if not self.allowed():
            return self.json(403, {"error": "Open the application from its local address."})
        url = urlsplit(self.path)
        if url.path in STATIC_FILES:
            name, mime = STATIC_FILES[url.path]
            return self.reply(200, (ROOT / "public" / name).read_bytes(), mime)
        if url.path == "/api/demo":
            return self.json(200, dict(source=dataset_metadata("demo", DEMO), analysis=analyze(DEMO), uploadLimit=MAX_UPLOAD))
        return self.json(404, {"error": "Page not found."})

    def do_POST(self):
        if not self.allowed() or self.headers.get("X-Utilities-Request") != "1":
            return self.json(403, {"error": "Open the application from its local address."})
        if not WORK_SLOTS.acquire(blocking=False):
            return self.json(503, {"error": "The workspace is busy. Please try again shortly."})
        try:
            self.process_post()
        except (BrokenPipeError, ConnectionResetError):
            return
        except (ValidationError, json.JSONDecodeError, UnicodeError) as error:
            self.json(400, {"error": str(error) if isinstance(error, ValidationError) else "The request could not be read."})
        except Exception:
            logging.exception("Workspace operation failed")
            self.json(500, {"error": "The operation could not be completed. Check the application log for details."})
        finally:
            WORK_SLOTS.release()

    def process_post(self):
        path = urlsplit(self.path).path
        length_header = self.headers.get("Content-Length", "")
        if not length_header.isdecimal():
            return self.json(411, {"error": "A request length is required."})
        length = int(length_header)
        if not 0 < length <= (MAX_UPLOAD if path == "/api/upload" else 4096):
            self.close_connection = True
            return self.json(413, {"error": "The request exceeds the upload limit of 5 MB."})
        body = self.rfile.read(length)
        if len(body) != length:
            raise ValidationError("The upload was interrupted. Choose the file and try again.")
        if path == "/api/upload":
            name = unquote(self.headers.get("X-Workbook-Name", "")).replace("\\", "/").split("/")[-1]
            name = "".join(c for c in name if c.isprintable())[:180]
            dataset = read_workbook(body, name)
            result = analyze(dataset)
            token = store_dataset(dataset)
            return self.json(200, dict(source=dataset_metadata(token, dataset), analysis=result, uploadLimit=MAX_UPLOAD))
        if path not in ("/api/analysis", "/api/report/pdf", "/api/report/xlsx", "/api/template"):
            return self.json(404, {"error": "Page not found."})
        payload = json.loads(body)
        if not isinstance(payload, dict):
            raise ValidationError("The report request is invalid.")
        if path == "/api/template":
            return self.reply(200, excel_report(None, None), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Utilities-Upload-Template.xlsx")
        token, year, site = (payload.get(key) for key in ("token", "year", "site"))
        if not isinstance(token, str) or type(year) is not int or not isinstance(site, str):
            raise ValidationError("Choose an available workbook, fiscal year and site.")
        dataset = get_dataset(token)
        result = analyze(dataset, dict(year=year, site=site))
        if path == "/api/analysis":
            return self.json(200, result)
        source = dataset_metadata(token, dataset)
        filename = f"Utilities-Report-FY{year}-{site.replace(' ', '-')}"
        if path.endswith("/pdf"):
            return self.reply(200, pdf_report(source, result), "application/pdf", f"{filename}.pdf")
        return self.reply(200, excel_report(source, result), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"{filename}.xlsx")

    def log_message(self, message, *args):
        logging.info(message, *args)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"Utilities Intelligence running at http://localhost:{server.server_port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
