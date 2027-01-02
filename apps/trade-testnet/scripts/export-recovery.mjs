/** Save the Recovery page as plain files that any web server can host, without Brant.
 * Usage: node scripts/export-recovery.mjs <Brant origin> <new folder>
 * Serve the folder at the root of a site. The page then reads CKB and sends recoveries by itself. */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const [origin, folder] = process.argv.slice(2);
if (!origin || !folder) throw Error("Pass the Brant origin and a new folder");
const read = async path => {
  const response = await fetch(new URL(path, origin));
  if (!response.ok) throw Error(`${path} returned ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};
await mkdir(folder);
const page = await read("/portfolio?manage=recovery"), files = JSON.parse(await read("/api/recovery-files"));
await writeFile(join(folder, "index.html"), page);
await mkdir(join(folder, "portfolio"));
await writeFile(join(folder, "portfolio", "index.html"), page);
for (let at = 0; at < files.length; at += 8) await Promise.all(files.slice(at, at + 8).map(async path => {
  if (!/^\/_next\/static\/[\w./%()[\]~@+-]+$/.test(path) || decodeURIComponent(path).includes("..")) throw Error("Unexpected file " + path);
  const target = join(folder, ...path.split("/").map(decodeURIComponent));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, await read(path));
}));
console.log(`Saved the Recovery page and ${files.length} files to ${folder}`);
