# Meridian 1.1.0 handoff

Choose Meridian.html for standalone play or import Meridian.personal-extension.zip under Settings → Addons → External Extensions. The extension requires approval for full page access. See the [guide](../../Meridian-Guide.md) for server setup. No private campaign data or maps are included.

Export a backup from 1.0 before upgrading. Use Files → Load file to resume on another device or origin. The existing browser database name is retained. Opening a legacy game initializes command assignments, zero experience and 100% readiness. New exports use format version 2. To go back to 1.0, restore your original export.

For a smoke test, open Forces → Command roster & records. Rename a group, reassign a formation, issue Recover all and resolve a turn. Verify its record, rewind and export. Load the file and confirm the assignments remain intact.

Checked locally with seeded simulations, legacy imports, a 390 × 790 browser viewport, simulated extension host and manifest lint. Live Marinara installation and physical Android performance still need testing.

Run `sha256sum -c SHA256SUMS` from this folder to check release integrity.
