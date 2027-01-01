"""Run SheetPulse locally on the loopback interface."""

import argparse
import getpass
import json
import secrets
from pathlib import Path

from werkzeug.security import generate_password_hash

from app import app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8774)
    args = parser.parse_args()
    local_settings = Path(__file__).with_name(".sheetpulse.local.json")
    if local_settings.is_file():
        with local_settings.open(encoding="utf-8") as settings_file:
            settings = json.load(settings_file)
        for key in ("SHEETPULSE_USER_ID", "SHEETPULSE_PASSWORD_HASH", "SECRET_KEY"):
            if not app.config[key]:
                app.config[key] = settings[key]
    if not app.config["SHEETPULSE_USER_ID"] or not app.config["SHEETPULSE_PASSWORD_HASH"]:
        user_id = input("Choose a User ID for this local session: ").strip()
        password = getpass.getpass("Choose a password (12 or more characters): ")
        if not user_id or len(user_id) > 120 or not 12 <= len(password) <= 256:
            parser.error("Use a User ID of 1–120 characters and a password of 12–256 characters.")
        app.config.update(SHEETPULSE_USER_ID=user_id, SHEETPULSE_PASSWORD_HASH=generate_password_hash(password))
    if not app.secret_key:
        app.secret_key = secrets.token_hex(32)
    app.run(host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
