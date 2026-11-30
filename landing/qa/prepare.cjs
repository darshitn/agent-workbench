"use strict";
// Isolated review pages. None of the fixture or prototype controls ship in dist/landing.
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const root = path.resolve(__dirname, "../..");
const review = path.join(root, "obj/landing-review");
fs.mkdirSync(review, { recursive: true });
const output = path.join(root, "dist/landing");
const doc = fs
  .readFileSync(path.join(output, "index.html"), "utf8")
  .replaceAll('"assets/', '"../../dist/landing/assets/')
  .replaceAll('"downloads/', '"../../dist/landing/downloads/');
const hero = doc.match(/<section class="hero"[\s\S]*?<\/section>/)[0];
const lab = doc.match(/<section id="workspace"[\s\S]*?<\/section>/)[0];
const compare = [
  doc,
  doc
    .replace(hero, "<!--hero-->")
    .replace(lab, hero)
    .replace("<!--hero-->", lab),
  doc.replace(
    "</head>",
    '<style>.hero-grid{display:flex;flex-direction:column;align-items:flex-start}.hero-copy{padding-bottom:5px}.hero h1{font-size:clamp(3rem,8vw,8rem)}.hero h1 span{display:inline}.hero h1 span+span:before{content:" "}.hero .intro{max-width:60ch}.instrument{align-self:center;width:min(100%,800px);aspect-ratio:2/1}.instrument .module{width:80%;margin:auto}.hero .platform{display:none}</style></head>',
  ),
];
compare.forEach((page, i) =>
  fs.writeFileSync(path.join(review, "direction-" + (i + 1) + ".html"), page),
);
esbuild.buildSync({
  entryPoints: [path.join(__dirname, "../workspace.jsx")],
  bundle: true,
  minify: true,
  outfile: path.join(review, "qa-demo.js"),
  define: { __QA__: "true", "process.env.NODE_ENV": '"production"' },
});
const control =
  '<label style="display:block;padding:12px">Review fixture <select id="fixture"><option>demo</option><option>long</option><option>empty</option><option>one</option><option>many</option></select></label><script>const field=document.querySelector("#fixture");field.value=new URLSearchParams(location.search).get("fixture")||"demo";field.onchange=()=>{const url=new URL(location.href);url.searchParams.set("fixture",field.value);url.hash="workspace";location.assign(url)}</script>';
fs.writeFileSync(
  path.join(review, "stress.html"),
  doc
    .replace("../../dist/landing/assets/workspace.js", "qa-demo.js")
    .replace('<div id="lab-root">', control + '<div id="lab-root">'),
);
