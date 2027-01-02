"""X-Cell+ web application."""

import os
import secrets
from datetime import timedelta
from pathlib import Path
from urllib.parse import unquote, urlsplit

from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.security import check_password_hash

from analysis import ValidationError, analyze, read_workbook, dataset_metadata
from reports import excel_report, pdf_report

ROOT = Path(__file__).resolve().parent
UPLOAD_LIMIT = 4_000_000
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
app = Flask(__name__, static_folder=None)
app.config.update(
    MAX_CONTENT_LENGTH=UPLOAD_LIMIT,
    SECRET_KEY=os.environ.get("SHEETPULSE_SESSION_KEY"),
    SHEETPULSE_USER_ID=os.environ.get("SHEETPULSE_USER_ID"),
    SHEETPULSE_PASSWORD_HASH=os.environ.get("SHEETPULSE_PASSWORD_HASH"),
    SESSION_COOKIE_NAME="sheetpulse_session",
    SESSION_COOKIE_SECURE=os.environ.get("VERCEL") == "1",
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
    SESSION_REFRESH_EACH_REQUEST=False,
)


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


@app.before_request
def require_session():
    if request.path.startswith("/api/") and request.endpoint not in (None, "session_status", "login"):
        if session.get("user_id") != app.config["SHEETPULSE_USER_ID"] or not session.get("user_id"):
            return jsonify(error="Sign in to continue."), 401


@app.after_request
def response_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; "
        "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    )
    if request.path == "/" or request.path.startswith("/api/"):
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


@app.get('/<any("styles.css","app.js","envolta-logo.jpeg","x-cell-logo.jpeg","x-cell-icon.svg","industrial-header.png"):filename>')
def asset(filename):
    return send_from_directory(ROOT / "public", filename)


@app.get('/fonts/<any("inter.woff2","manrope.woff2","inter-OFL.txt","manrope-OFL.txt"):filename>')
def font_asset(filename):
    return send_from_directory(ROOT / "public" / "fonts", filename)


def uploaded_dataset():
    if request.mimetype != "application/octet-stream":
        raise ValidationError("Choose an Excel workbook to upload.")
    name = unquote(request.headers.get("X-Workbook-Name", "")).replace("\\", "/").split("/")[-1]
    name = "".join(c for c in name if c.isprintable())
    if len(name) > 180:
        name = name[:175] + name[-5:]
    return read_workbook(request.get_data(cache=False), name)


def selected_dataset():
    year = request.args.get("year", type=int)
    site = request.args.get("site")
    prior = request.args.get("compareYear")
    compare_year = request.args.get("compareYear", type=int)
    if year is None or not site or (prior is not None and compare_year is None):
        raise ValidationError("Choose an available fiscal year and plant.")
    dataset = uploaded_dataset()
    return dataset, analyze(dataset, dict(year=year, site=site, compareYear=compare_year))


@app.get("/api/session")
def session_status():
    return jsonify(signedIn=bool(session.get("user_id")) and session["user_id"] == app.config["SHEETPULSE_USER_ID"],
                   uploadLimit=UPLOAD_LIMIT)


@app.post("/api/login")
def login():
    user = app.config["SHEETPULSE_USER_ID"]
    password_hash = app.config["SHEETPULSE_PASSWORD_HASH"]
    key = app.secret_key
    if not user or not password_hash or not key or len(key) < 32:
        return jsonify(error="Sign-in is unavailable. Contact your X-Cell+ administrator."), 503
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Enter your User ID and password."), 400
    name, password = payload.get("userId"), payload.get("password")
    if not isinstance(name, str) or not isinstance(password, str) or not 0 < len(name) <= 120 or not 0 < len(password) <= 256:
        return jsonify(error="Enter your User ID and password."), 400
    password_matches = check_password_hash(password_hash, password)
    user_matches = secrets.compare_digest(user.encode(), name.strip().encode())
    if not (user_matches and password_matches):
        return jsonify(error="User ID or password is incorrect."), 401
    session.clear()
    session["user_id"] = user
    return jsonify(signedIn=True)


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(signedIn=False)


@app.post("/api/upload")
def upload():
    dataset = uploaded_dataset()
    return jsonify(source=dataset_metadata("upload", dataset), analysis=analyze(dataset), uploadLimit=UPLOAD_LIMIT)


@app.post("/api/analysis")
def filtered_analysis():
    _, result = selected_dataset()
    return jsonify(result)


def attachment(content, media_type, filename):
    return app.response_class(content, mimetype=media_type, headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
    })


@app.post("/api/report/<any(pdf,xlsx):kind>")
def report(kind):
    dataset, result = selected_dataset()
    source = dataset_metadata("upload", dataset)
    name = f"X-Cell-Plus-FY{result['year']}.{kind}"
    if kind == "pdf":
        return attachment(pdf_report(source, result), "application/pdf", name)
    return attachment(excel_report(source, result), XLSX, name)


@app.post("/api/template")
def template():
    return attachment(excel_report(None, None), XLSX, "Utilities-Upload-Template.xlsx")
