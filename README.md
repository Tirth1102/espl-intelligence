# Envolta SheetPulse

SheetPulse analyzes monthly power and steam workbooks after sign-in and upload. The app starts with an empty dashboard. Uploaded files remain in browser memory for the current tab and are sent to the server for validation, analysis, and exports. The server processes each request in memory. Refreshing or signing out clears the active workbook.

## Run on Windows

Install the Python dependencies once:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Run `.\Start-Utilities.ps1` or `.\.venv\Scripts\python.exe server.py`, then open [the local dashboard](http://127.0.0.1:8774). The launcher uses the ignored local settings file `.sheetpulse.local.json` when present. Otherwise, it prompts you to choose credentials unless the environment settings below are already supplied. Use `--port 8775` with `server.py` if the default port is in use.

## Configure the Vercel deployment

The existing private repository and Flask preset can be reused. In Vercel, open the project’s environment variable settings and supply:

| Variable | Value |
| --- | --- |
| `SHEETPULSE_USER_ID` | The sign-in ID you choose |
| `SHEETPULSE_PASSWORD_HASH` | A Werkzeug password hash |
| `SHEETPULSE_SESSION_KEY` | A random secret of at least 32 characters |

Generate the password hash and session key locally. The password prompt hides what you type:

```powershell
.\.venv\Scripts\python.exe -c "from getpass import getpass; from werkzeug.security import generate_password_hash; print(generate_password_hash(getpass('SheetPulse password: ')))"
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
```

Store the two resulting values as sensitive environment variables and apply them to the target environment before deploying. The app refuses sign-in when the settings are missing. Keep real workbooks, the ignored local demo file, passwords, and environment values out of Git. The Vercel app exposes no built-in demo endpoint.

## Reporting workbook

- Provide one pair of worksheets named `POWER-<Plant>` and `STEAM-<Plant>` for each plant. The four-plant input has Ankleshwar, Vapi, Sanand and Halol. An earlier workbook with Dahej and Indrad uses those names in the plant selector. **Total** includes every plant in the active workbook.
- The template keeps header and unit rows at 3–4 for Power and 2–3 for Steam. Use Excel dates on the first of each month, explicit zeros for unused sources and blank inputs for future periods. Uploads are limited to 4 MB.
- Power volume is measured in lakh kWh in the charts and GWh in the KPI. Costs are in lakh INR. Rates divide summed costs by summed volumes. The dashboard displays the workbook’s Solar columns as **Green** and leaves rates unavailable when the volume is zero.
- Select a source in a chart legend to focus the scale on that source. Select it again to restore all three.
- Fiscal years run April through March. The optional comparison aligns the same fiscal months and omits comparison points if a plant record is missing on either side. The KPI changes continue to use the same months in the immediately previous fiscal year.
- The Power mix chart shows consumption shares for the selected fiscal year or month.
