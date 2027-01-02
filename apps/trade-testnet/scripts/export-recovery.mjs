/** Save the Recovery page as plain files that any web server can host, without Brant.
 * Usage: node scripts/export-recovery.mjs <Brant origin> <new folder> [address path, such as /brant/v1/] [version]
 * The page then reads CKB, builds recoveries in the browser and sends them to CKB by itself. */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const [origin, folder, at = "/", version = "copy"] = process.argv.slice(2);
if (!origin || !folder) throw Error("Pass the Brant origin and a new folder");
if (!/^\/(?:[\w.-]+\/)*$/.test(at) || !/^[\w.-]+$/.test(version)) throw Error("The address path or version is not valid");
const read = async path => {
  const response = await fetch(new URL(path, origin));
  if (!response.ok) throw Error(`${path} returned ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};
const moved = text => at === "/" ? text : text.replace(/\/(_next|brand|fonts)\//g, (_, name) => `${at}${name}/`);
const hashes = {};
const save = async (name, body) => {
  const target = join(folder, ...name.split("/"));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
  hashes[name] = createHash("sha256").update(body).digest("hex");
};
await mkdir(folder);
const files = JSON.parse(await read("/api/recovery-files"));
// The menus lead to screens that need Brant's server, so the copy leaves them out.
const head = `<meta name="brant-copy" content="${version}"/><style>.brant-nav,.brant-tabbar,.xc-tabs{display:none!important}.brant-header a{pointer-events:none}</style></head>`;
const page = (await read("/portfolio?manage=recovery")).toString("utf8");
if (page.split("</head>").length !== 2 || !/<title>[^<]*<\/title>/.test(page)) throw Error("The page layout changed");
await save("index.html", moved(page).replace(/<title>[^<]*<\/title>/, "<title>Brant Recovery · CKB Pudge Testnet</title>").replace("</head>", () => head));
for (let from = 0; from < files.length; from += 8) await Promise.all(files.slice(from, from + 8).map(async path => {
  const name = decodeURIComponent(path).slice(1);
  if (!/^(?:_next\/static|brand|fonts)\/[\w./()[\]~@+-]+$/.test(name) || name.includes("..")) throw Error("Unexpected file " + path);
  const body = await read(path);
  await save(name, /\.(?:js|css)$/.test(name) ? moved(body.toString("utf8")) : body);
}));
await writeFile(join(folder, "version.json"), JSON.stringify({ version, sha256: Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => a < b ? -1 : 1)) }, null, 1) + "\n");
console.log(`Saved the Recovery page and ${files.length} files to ${folder}`);
