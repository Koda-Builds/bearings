#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const os = require("os");
const { pathToFileURL } = require("url");

const DEFAULT_MEMORY_DIR = path.join(
  os.homedir(),
  ".openclaw",
  "workspace",
  "memory"
);
const DEFAULT_DAYS = 7;

const CATEGORY_ORDER = [
  "Events",
  "People",
  "Threads",
  "Open Items",
  "Technical Notes",
];

const CATEGORY_RULES = {
  Events: {
    include: [
      { regex: /\b(event|decision|milestone|completed|done|ship|shipped|launch|launched|release|released|retro|incident|postmortem)\b/gi, weight: 2 },
      { regex: /\b(meeting|sync|review|demo|workshop|kickoff)\b/gi, weight: 1 },
    ],
    exclude: [],
  },
  People: {
    include: [
      { regex: /\b(people|person|attendees?|team|hiring|interview|candidate|onboard|onboarding|1:1|one-on-one)\b/gi, weight: 2 },
      { regex: /(?<!\S)@\w+(?!\.\w)/g, weight: 2 }, // @mentions but not emails
      { regex: /\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/g, weight: 1 },
    ],
    // Tech/product terms should not inflate People scores (e.g., "Gmail Setup", "Gemini API").
    exclude: [
      { regex: /\b(api|cli|db|database|infra|config|deployment|deploy|tool|script|service|server|cloud|aws|gcp|azure|docker|k8s|kubernetes|ci|cd|pipeline|package|dependency|bug|latency|schema|endpoint|cache|queue|build|release|version|sdk|repo|branch|commit|pr)\b/gi, weight: 2 },
      { regex: /\b(gmail|slack|jira|github|notion|figma|setup|dashboard|console|integration|oauth|gemini|openai|codex|claude|telegram|discord|drive|avatar|folder)\b/gi, weight: 2 },
      { regex: /\w+@\w+\.\w+/g, weight: 3 }, // email addresses are not people mentions
    ],
  },
  Threads: {
    include: [
      { regex: /\b(ongoing|thread|context|revisit|track|follow[- ]?through|topic)\b/gi, weight: 2 },
    ],
    exclude: [],
  },
  "Open Items": {
    include: [
      { regex: /\b(todo|tbd|fixme|follow[- ]?up|open question|next steps?|action items?)\b/gi, weight: 2 },
    ],
    exclude: [],
  },
  "Technical Notes": {
    include: [
      { regex: /\b(api|cli|db|database|infra|config|deployment|deploy|tool|script|service|server|cloud|aws|gcp|azure|docker|k8s|kubernetes|ci|cd|pipeline|package|dependency|bug|latency|schema|endpoint|cache|queue|build|release|version|sdk|repo|branch|commit|pr|engineering|dev|ops)\b/gi, weight: 2 },
    ],
    exclude: [],
  },
};

function printHelp() {
  const help = `bearings [options]
  --path <dir>     Memory directory (default: ~/.openclaw/workspace/memory/)
  --days <n>       Last N days (default: 7)
  --from <date>    Start date (YYYY-MM-DD)
  --to <date>      End date (YYYY-MM-DD)
  --output <file>  Write to file instead of stdout
  --smart          Use LLM-assisted classification (not implemented)
  --help           Show help
`;
  process.stdout.write(help);
}

function parseArgs(argv) {
  const args = { path: DEFAULT_MEMORY_DIR, days: DEFAULT_DAYS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help") {
      args.help = true;
      continue;
    }
    if (arg === "--path") {
      args.path = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === "--days") {
      args.days = Number(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg === "--from") {
      args.from = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === "--to") {
      args.to = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === "--output") {
      args.output = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === "--smart") {
      args.smart = true;
      continue;
    }
    process.stderr.write(`Unknown argument: ${arg}\n`);
    process.exit(1);
  }
  return args;
}

function isValidDateString(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function toLocalDate(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date, delta) {
  const next = new Date(date);
  next.setDate(next.getDate() + delta);
  return next;
}

function ensureDirectoryExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    process.stderr.write(`Memory directory not found: ${dirPath}\n`);
    process.exit(1);
  }
}

function resolveDateRange(args) {
  const today = new Date();
  const todayLocal = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (args.from || args.to) {
    let start;
    let end;

    if (args.from) {
      if (!isValidDateString(args.from)) {
        process.stderr.write("--from must be YYYY-MM-DD\n");
        process.exit(1);
      }
      start = toLocalDate(args.from);
    }

    if (args.to) {
      if (!isValidDateString(args.to)) {
        process.stderr.write("--to must be YYYY-MM-DD\n");
        process.exit(1);
      }
      end = toLocalDate(args.to);
    }

    if (!start && end) {
      const days = Number.isFinite(args.days) ? args.days : DEFAULT_DAYS;
      start = addDays(end, -(days - 1));
    }

    if (start && !end) {
      end = todayLocal;
    }

    if (start > end) {
      process.stderr.write("--from must be on or before --to\n");
      process.exit(1);
    }

    return { start, end };
  }

  const days = Number.isFinite(args.days) ? args.days : DEFAULT_DAYS;
  const end = todayLocal;
  const start = addDays(end, -(days - 1));
  return { start, end };
}

function buildDateList(start, end) {
  const dates = [];
  for (let cursor = new Date(start); cursor <= end; cursor = addDays(cursor, 1)) {
    dates.push(formatDate(cursor));
  }
  return dates;
}

function normalizeLine(line) {
  return line
    .replace(/^\s*[-*+]\s*/, "")
    .replace(/^\s*\d+\.\s*/, "")
    .replace(/^\s*\[\s*[xX ]\s*\]\s*/, "")
    .trim();
}

function scoreForRule(text, rule) {
  const matches = text.match(rule.regex);
  return matches ? matches.length * rule.weight : 0;
}

function scoreCategories(text) {
  const scores = {};
  for (const category of CATEGORY_ORDER) {
    const rules = CATEGORY_RULES[category];
    let score = 0;
    for (const rule of rules.include) {
      score += scoreForRule(text, rule);
    }
    for (const rule of rules.exclude) {
      score -= scoreForRule(text, rule);
    }
    scores[category] = score;
  }
  return scores;
}

function pickBestCategory(scores) {
  let bestCategory = CATEGORY_ORDER[0];
  let bestScore = scores[bestCategory];
  for (const category of CATEGORY_ORDER) {
    const score = scores[category];
    if (score > bestScore) {
      bestScore = score;
      bestCategory = category;
    }
  }
  return { category: bestCategory, score: bestScore };
}

function getSectionCategory(heading) {
  const scores = scoreCategories(heading);
  const best = pickBestCategory(scores);
  return best.score > 0 ? best.category : null;
}

function detectCategory(line) {
  const scores = scoreCategories(line);
  const best = pickBestCategory(scores);
  return best.score > 0 ? best.category : "Events";
}

function buildItem(line, date, filePath) {
  const label = formatDate(toLocalDate(date));
  const fileUrl = pathToFileURL(filePath).toString();
  return `${line} ([${label}](${fileUrl}))`;
}

function processFile(filePath, date, buckets) {
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  let currentCategory = null;
  let inCodeBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }

    if (/^#{1,6}\s+/.test(line)) {
      const heading = line.replace(/^#{1,6}\s+/, "");
      currentCategory = getSectionCategory(heading);
      continue;
    }

    if (inCodeBlock && currentCategory !== "Technical Notes") {
      continue;
    }

    const normalized = normalizeLine(rawLine);
    if (!normalized) continue;

    const category = currentCategory || detectCategory(normalized);
    buckets[category].push(buildItem(normalized, date, filePath));
  }
}

function buildDigest({ memoryPath, dates, filesRead, buckets, start, end }) {
  const lines = [];
  lines.push("# Memory Digest");
  lines.push("");
  lines.push(`- Days covered: ${dates.length} (${formatDate(start)} to ${formatDate(end)})`);
  lines.push(`- Files read: ${filesRead}`);
  lines.push(`- Source path: ${memoryPath}`);
  lines.push("");

  for (const category of CATEGORY_ORDER) {
    lines.push(`## ${category}`);
    if (buckets[category].length === 0) {
      lines.push("- (none)");
    } else {
      for (const item of buckets[category]) {
        lines.push(`- ${item}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  if (args.smart) {
    process.stdout.write("LLM classification not yet implemented\n");
    return;
  }

  const memoryPath = path.resolve(args.path);
  ensureDirectoryExists(memoryPath);

  const { start, end } = resolveDateRange(args);
  const dates = buildDateList(start, end);

  const buckets = {};
  for (const category of CATEGORY_ORDER) {
    buckets[category] = [];
  }

  let filesRead = 0;
  for (const date of dates) {
    const filePath = path.join(memoryPath, `${date}.md`);
    if (!fs.existsSync(filePath)) {
      continue;
    }
    filesRead += 1;
    processFile(filePath, date, buckets);
  }

  const digest = buildDigest({
    memoryPath,
    dates,
    filesRead,
    buckets,
    start,
    end,
  });

  if (args.output) {
    fs.writeFileSync(path.resolve(args.output), digest, "utf8");
  } else {
    process.stdout.write(digest);
  }
}

main();
