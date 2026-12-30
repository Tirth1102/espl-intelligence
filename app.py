"""Vercel entry point for ESPL Intelligence."""

import json
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote, urlsplit

from flask import Flask, jsonify, request, send_from_directory
from werkzeug.exceptions import RequestEntityTooLarge

from analysis import ValidationError, analyze, read_workbook, dataset_metadata
from reports import excel_report, pdf_report

ROOT = Path(__file__).resolve().parent
UPLOAD_LIMIT = 4_000_000
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = UPLOAD_LIMIT


@lru_cache(maxsize=1)
def demo():
    return json.loads((ROOT / "data/hosting-demo.json").read_text(encoding="utf-8"))


@app.before_request
def check_post():
    if request.method != "POST":
        return
    origin = request.headers.get("Origin")
    if origin:
        try:
            parsed = urlsplit(origin)
        except ValueError:
            return jsonify(error="Submit this request from the dashboard."), 403
        # The reverse proxy may terminate HTTPS before the function sees the request.
        if parsed.scheme not in ("http", "https") or parsed.netloc.lower() != request.host.lower():
            return jsonify(error="Submit this request from the dashboard."), 403
    if request.headers.get("X-Utilities-Request") != "1" or request.headers.get("Sec-Fetch-Site") == "cross-site":
        return jsonify(error="Submit this request from the dashboard."), 403


@app.after_request
def response_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    )
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.errorhandler(ValidationError)
def invalid_workbook(error):
    return jsonify(error=str(error)), 400


@app.errorhandler(RequestEntityTooLarge)
def upload_too_large(_error):
    return jsonify(error="Choose an Excel workbook of 4 MB or less."), 413


@app.get("/")
def home():
    return send_from_directory(ROOT / "public", "index.html")


@app.get("/<any(styles.css,app.js):filename>")
def asset(filename):
    return send_from_directory(ROOT / "public", filename)


def uploaded_dataset():
    if request.mimetype != "application/octet-stream":
        raise ValidationError("Choose an Excel workbook to upload.")
    name = unquote(request.headers.get("X-Workbook-Name", "")).replace("\\", "/").split("/")[-1]
    name = "".join(c for c in name if c.isprintable())
    if len(name) > 180:
        name = name[:175] + name[-5:]
    return read_workbook(request.get_data(cache=False), name)


def selected_dataset():
    if request.mimetype == "application/octet-stream":
        year = request.args.get("year", type=int)
        site = request.args.get("site")
        token = "upload"
        dataset = uploaded_dataset()
    else:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or payload.get("token") != "demo":
            raise ValidationError("Select the demo or upload an Excel workbook.")
        year, site = payload.get("year"), payload.get("site")
        token, dataset = "demo", demo()
    if type(year) is not int or not isinstance(site, str):
        raise ValidationError("Choose an available fiscal year and site.")
    return dataset, token, analyze(dataset, dict(year=year, site=site))


@app.get("/api/demo")
def demo_analysis():
    dataset = demo()
    return jsonify(source=dataset_metadata("demo", dataset), analysis=analyze(dataset), uploadLimit=UPLOAD_LIMIT)


@app.post("/api/upload")
def upload():
    dataset = uploaded_dataset()
    return jsonify(source=dataset_metadata("upload", dataset), analysis=analyze(dataset), uploadLimit=UPLOAD_LIMIT)


@app.post("/api/analysis")
def filtered_analysis():
    _, _, result = selected_dataset()
    return jsonify(result)


def attachment(content, media_type, filename):
    return app.response_class(content, mimetype=media_type, headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
    })


@app.post("/api/report/<any(pdf,xlsx):kind>")
def report(kind):
    dataset, token, result = selected_dataset()
    source = dataset_metadata(token, dataset)
    name = f"Utilities-Report-FY{result['year']}-{result['site'].replace(' ', '-')}.{kind}"
    if kind == "pdf":
        return attachment(pdf_report(source, result), "application/pdf", name)
    return attachment(excel_report(source, result), XLSX, name)


@app.post("/api/template")
def template():
    return attachment(excel_report(None, None), XLSX, "Utilities-Upload-Template.xlsx")
