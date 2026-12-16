const fs = require("node:fs");
const path = require("node:path");

const sourceRoot = path.join(__dirname, "..", "src");
const violations = [];
const colorPattern =
  /\bbg-white\b|\btext-gray-|\bbg-gray-|\bborder-gray-|#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F])/g;

function scan(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (path.relative(sourceRoot, filePath) !== "theme") scan(filePath);
      continue;
    }

    if (!entry.isFile() || !/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) continue;
    const source = fs.readFileSync(filePath, "utf8");
    for (const match of source.matchAll(colorPattern)) {
      const line = source.slice(0, match.index).split("\n").length;
      violations.push(`${path.relative(sourceRoot, filePath)}:${line}: ${match[0]}`);
    }
  }
}

scan(sourceRoot);

if (violations.length > 0) {
  console.error("Hard-coded colors found outside src/theme:");
  console.error(violations.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Color check passed: no banned utility colors or raw hex values outside src/theme.");
}
