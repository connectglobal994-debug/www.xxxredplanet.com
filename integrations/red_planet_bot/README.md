# Red Planet Mission Control export

Use one of the options below to prepare a read-only snapshot for [Trading Center](https://www.xxxredplanet.com/trading). The exporter runs offline on Python 3.10 or later. It does not import the bot, change its configuration, start a watcher, connect to MT5 or send orders.

Sign in to Trading Center, select the website **demo** account and copy its pairing code. The code contains two public website IDs separated by a slash. Never enter a broker login, API key or session token. Copy `mission_export.py` beside `D:\RED_PLANET_BOT\app.py`.

## PowerShell

Run these commands on the bot PC. This option leaves Mission Control unchanged.

```powershell
Set-Location 'D:\RED_PLANET_BOT'
$pair = Read-Host 'Paste the website pairing code'
$file = Join-Path $HOME ("Downloads\mission-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".json")
python -I -S -B .\mission_export.py --pair $pair --report latest --output $file
if ($LASTEXITCODE -eq 0) { Get-Content -LiteralPath $file }
```

Review the JSON, then import that file from Downloads into the same signed-in demo account **within two minutes**. Prepare a new file if it expires. Existing files are never overwritten.

- `--report latest` selects the most recently modified Stage 6 manifest in `backtesting\reports`. For a specific archive, replace `latest` with the folder name alone, such as `identity_q3i5eebj`.
- Replace `--report latest` with `--runtime` for an explicitly disconnected dry run. Mission Control’s engine data must report `dry_run=true`, `live_trading=false` and `mt5_connected=false`. Missing or conflicting safety evidence stops the export. Leave safety settings unchanged and use a Stage 6 report instead.

## Optional Streamlit button

In Mission Control v50, add these two lines inside `dashboard()`, immediately after the `page = st.radio(...)` line in `with st.sidebar:`. Match that line's indentation.

```python
        from mission_export import export_panel
        export_panel(st, ROOT)
```

Start the dashboard as usual with `python -B -m streamlit run app.py --server.address 127.0.0.1`. Open **Export to Trading Center**, paste the pairing code, choose the source and click **Prepare snapshot**. Review the fields, download the JSON and import it on the website. The portal's optional observer connection is separate. No observer secret or network setup is needed for the file flow.

## Reading a snapshot

Stage 6 totals cover the scored CSV rows whose hashes match the local report manifest. Successful controls, expected blocks and denials, and OK rows count as passes. Review and inconclusive verdicts remain flagged even if all counted rows match. Stage 6.3.2 covers 62 rescored cases plus 30 traces. Stage 6.3.3 covers 160 rows across four scored tables, excluding the separate 188 repeated regression checks. These counts describe offline checks only. Local files are self-reported and their origin is unverified.

`emitted_at` is the export time. `observed_at` is the engine heartbeat, or null when unavailable, including Stage 6 archives. A new export cannot refresh an old heartbeat. Only explicitly simulated account metrics embedded in the same runtime snapshot are eligible. Broker identifiers, credentials, paths, logs and individual positions stay local.

To run the offline fixture tests, keep both Python files together and run `python -B -m unittest -v test_mission_export` from that folder.
