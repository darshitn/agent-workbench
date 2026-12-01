"use strict";
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const postcss = require("postcss");
const tailwind = require("tailwindcss");
const { planRelease } = require("../scripts/site-release.cjs");
const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const output = path.join(dist, "landing");
const assetDir = path.join(output, "assets");

async function build() {
  fs.mkdirSync(dist, { recursive: true });
  const packages = Object.fromEntries(
    fs
      .readdirSync(dist, { withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => [f.name, fs.statSync(path.join(dist, f.name)).size]),
  );
  const release = planRelease(packages, process.env);
  fs.mkdirSync(assetDir, { recursive: true });
  fs.cpSync(path.join(__dirname, "assets"), assetDir, { recursive: true });
  fs.copyFileSync(
    path.join(root, "PRIVACY.md"),
    path.join(assetDir, "privacy.txt"),
  );
  const notices = [
    "react/LICENSE",
    "react-dom/LICENSE",
    "scheduler/LICENSE",
    "sonner/LICENSE.md",
  ].map(
    (name) =>
      name +
      "\n\n" +
      fs.readFileSync(path.join(__dirname, "node_modules", name), "utf8"),
  );
  fs.writeFileSync(
    path.join(assetDir, "software-licenses.txt"),
    notices.join("\n\n"),
  );
  const css = fs.readFileSync(path.join(__dirname, "styles.css"), "utf8");
  const styles = await postcss([
    tailwind({
      content: [path.join(__dirname, "workspace.jsx")],
      corePlugins: { preflight: false },
    }),
  ]).process(css, { from: undefined });
  fs.writeFileSync(path.join(assetDir, "page.css"), styles.css);
  await esbuild.build({
    entryPoints: [path.join(__dirname, "workspace.jsx")],
    bundle: true,
    minify: true,
    legalComments: "eof",
    outfile: path.join(assetDir, "workspace.js"),
    define: { "process.env.NODE_ENV": '"production"', __QA__: "false" },
  });
  const restricted = release.mode === "restricted";
  const access = "https://github.com/" + release.repository + "/releases";
  const version = restricted
    ? "Repository access"
    : release.builds.some((b) => b.size)
      ? "v" + release.version
      : "Builds unavailable";
  const builds = restricted
    ? '<a class="button primary" href="' +
      access +
      '">Open repository releases ↗</a>'
    : release.builds
        .map((b) => {
          const text =
            "<span><strong>" +
            b.label +
            "</strong><small>" +
            b.type +
            " · " +
            (b.size ? (b.size / 1048576).toFixed(1) + " MiB" : "Unavailable") +
            "</small></span>";
          if (!b.size) return '<div class="build">' + text + "</div>";
          fs.mkdirSync(path.join(output, "downloads"), { recursive: true });
          fs.copyFileSync(
            path.join(dist, b.file),
            path.join(output, "downloads", b.file),
          );
          return (
            '<a class="build" download href="downloads/' +
            b.file +
            '">' +
            text +
            '<span class="build-icon" aria-hidden="true">↓</span></a>'
          );
        })
        .join("\n");
  const downloadDir = path.join(output, "downloads");
  if (fs.existsSync(downloadDir))
    for (const file of fs.readdirSync(downloadDir)) {
      if (
        /^Agent-Workbench-(Setup-[\d.]+-x64\.exe|[\d.]+-mac-(arm64|x64)\.zip)$/.test(
          file,
        ) &&
        !release.builds.some((b) => b.size && b.file === file)
      )
        fs.unlinkSync(path.join(downloadDir, file));
    }
  const page = fs
    .readFileSync(path.join(__dirname, "template.html"), "utf8")
    .replaceAll("<!--version-->", version)
    .replace("<!--offer-->", restricted ? "Preview access" : "Get the preview")
    .replace("<!--builds-->", builds);
  fs.writeFileSync(path.join(output, "index.html"), page);
  console.log("Built " + output + " for " + version);
}
build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
