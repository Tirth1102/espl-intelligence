# ESPL Intelligence

An executive reporting workspace for power and steam at Dahej and Indrad. The Vercel deployment loads a synthetic demo. The local launcher uses the supplied demo data when the private `data/demo.json` file is present.

## Run on Windows

From this directory, run:

```powershell
.\Start-Utilities.ps1
```

Open [the dashboard](http://localhost:8765). Keep the terminal open while using the application. Use `-Port 8766` if port 8765 is occupied.

The launcher uses the bundled Codex workspace runtime when installed. With a separate installation, install the Python packages in `requirements.txt` and run `python server.py`. Both report formats are generated in Python.

## Preview the Vercel version locally

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m flask --app app run --port 8768
```

Open [the Flask preview](http://127.0.0.1:8768). The Flask version accepts workbooks up to 4 MB. It retains the selected file in the current browser tab and sends it again when applying filters or exporting. Refreshing the page resets the dashboard to the synthetic demo.

## Deploy from GitHub

1. Create an empty **private** repository named `espl-intelligence` in GitHub. Keep the supplied demo data and real workbooks out of GitHub. The root `.gitignore` excludes `data/demo.json`.
2. From the project directory, stage and review the deployable files:

   ```powershell
   git add -- .gitignore README.md Start-Utilities.ps1 requirements.txt vercel.json app.py server.py analysis.py reports.py excel_report.py public data/hosting-demo.json
   git diff --cached --name-only
   git diff --cached --stat
   ```

3. Commit and push. Replace `YOUR-ORG` with your GitHub organization or account:

   ```powershell
   git commit -m "Prepare ESPL Intelligence for Vercel"
   git branch -M main
   git remote add origin https://github.com/YOUR-ORG/espl-intelligence.git
   git push -u origin main
   ```

4. In Vercel, use **Add New → Project** and import the repository into your team. Choose **Flask** with the repository root as the Root Directory. Leave the build and output settings at their defaults. Use `main` as the Production Branch. The app needs no environment variables for the synthetic demo, upload, filters, or exports.
5. Deploy and open the assigned URL. Verify the synthetic demo, upload a template-compatible test file, change fiscal year and site, then open both downloaded reports.
6. Before uploading company data, enable **Project → Settings → Deployment Protection → All Deployments → Vercel Authentication**. Verify access with an authorized account and verify that a signed-out browser is blocked.

See the [Vercel Flask guide](https://vercel.com/docs/frameworks/backend/flask), [GitHub integration guide](https://vercel.com/docs/git/vercel-for-github), and [Deployment Protection guide](https://vercel.com/docs/deployment-protection).

## Workbook format

Use the four site sheets named `POWER-Dahej`, `POWER-Indrad`, `STEAM-Dahej`, and `STEAM-Indrad`. The expected header and unit rows are 3–4 for power and 2–3 for steam. A blank workbook is available under **Data sources**. Component volume and cost fields are required for each reported month. Enter zero when a component is unused. Leave unused future rows blank. Use actual Excel dates on the first of each month. The optional source `Summary` tab and annual subtotal rows are excluded from the calculations.

Input formulas use the values saved in the workbook. Refresh formulas in Excel and save before uploading. The app validates the template, rejects unreadable inputs and reports discrepancies between component sums and workbook totals. The local launcher accepts standard .xlsx files up to 5 MiB. The Vercel version accepts files up to 4 MB.

## Reporting definitions

- The fiscal year runs from April through March. The dashboard starts at the latest fiscal year in the workbook and reports through its latest populated month.
- Year-on-year movement uses the same months one year earlier. Headline comparisons require complete coverage on both sides. Partial totals include the available inputs and carry a coverage warning.
- Power is reported in GWh or lakh kWh as labeled. Steam is reported in tonnes. Weighted rates divide summed cost by summed quantity, converting to ₹/kWh and ₹/kg. Zero denominators produce an unavailable rate.
- Each utility shows its largest matched monthly rate increase if it reaches 10%. Increases of 25% or more are marked critical. These review thresholds were selected for this application and can be changed in `analysis.py`.
- PDF and Excel exports use the current site and fiscal year. The Excel report includes monthly details, source row references and formula-linked results.

The local server binds to the loopback interface. Upload contents are parsed locally and normalized data is held in memory for up to four hours, subject to a 24-workbook limit. On Vercel, each request processes the workbook in memory and returns the requested result.
