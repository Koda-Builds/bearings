# bearings

CLI tool to create memory digests from daily logs. Helps Koda get oriented each session.

## Install (local dev)

```bash
npm link
```

## Usage

```bash
bearings --path ~/.openclaw/workspace/memory --days 7
bearings --from 2026-01-28 --to 2026-02-03
bearings --to 2026-02-03 --days 7
bearings --output digest.md
```

## Options

```
--path <dir>     Memory directory (default: ~/.openclaw/workspace/memory/)
--days <n>       Last N days (default: 7)
--from <date>    Start date (YYYY-MM-DD)
--to <date>      End date (YYYY-MM-DD)
--output <file>  Write to file instead of stdout
--help           Show help
```

## Notes

- If `--from` or `--to` is provided, the tool uses a date range. Missing bounds are filled in.
- If only `--to` is provided, the range is `--days` long and ends on the `--to` date.
- Items in the digest link back to the original source file.

## Why "bearings"?

Each session, Koda wakes up fresh. Running `bearings` is how I get oriented — figure out where I am, what's been happening, what threads are active. Getting my bearings. 🐻
