// Fail the build (and the pre-commit hook) when the Apple Watch faces the site
// and the iOS app offer don't match their files. One list names them,
// apps/web/src/assets/watch-faces/watch-faces.json, and each face's id names
// its files:
//
//   apps/web/src/assets/watch-faces/<id>.webp    its preview
//   apps/web/public/watch-faces/<id>.watchface   the face, as the Watch app exports it
//
// Both apps read the same files, so a face missing one of them, or a file no
// face names, is caught here rather than on someone's iPhone. Apple's badge,
// which Apple asks every face be offered with, has to be in both apps once
// there's a face to offer.
//
//   node scripts/check-watch-faces.mjs
import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = "apps/web/src/assets/watch-faces";
const FILES = "apps/web/public/watch-faces";
const MANIFEST = `${ASSETS}/watch-faces.json`;
const WEB_BADGE = "apps/web/src/assets/add-apple-watch-face.svg";
const IOS_BADGE =
  "apps/ios/HorizonCalendar/Assets.xcassets/AddAppleWatchFace.imageset";
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Every zip starts with a local file header, and a .watchface is a zip.
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const problems = [];
const at = (file) => path.join(ROOT, file);
const listed = (dir, extension) =>
  existsSync(at(dir))
    ? readdirSync(at(dir)).filter((name) => name.endsWith(extension))
    : [];

let faces = [];
try {
  faces = JSON.parse(readFileSync(at(MANIFEST), "utf8"));
} catch (error) {
  problems.push(`${MANIFEST} can't be read: ${error.message}`);
}

if (!Array.isArray(faces)) {
  problems.push(`${MANIFEST} must be a list of faces.`);
  faces = [];
}

const ids = new Set();
for (const [index, face] of faces.entries()) {
  const where = `${MANIFEST}, face ${index + 1}`;
  if (typeof face?.id !== "string" || !ID.test(face.id)) {
    problems.push(`${where}: "id" must be lowercase words joined by hyphens.`);
    continue;
  }
  for (const key of ["name", "watches"]) {
    if (typeof face[key] !== "string" || face[key].trim() === "") {
      problems.push(`${where} (${face.id}): "${key}" must be some text.`);
    }
  }
  if (ids.has(face.id))
    problems.push(`${where}: "${face.id}" is listed twice.`);
  ids.add(face.id);

  const preview = `${ASSETS}/${face.id}.webp`;
  if (!existsSync(at(preview)))
    problems.push(`${face.id} has no preview at ${preview}.`);

  const file = `${FILES}/${face.id}.watchface`;
  if (!existsSync(at(file))) {
    problems.push(`${face.id} has no face file at ${file}.`);
  } else if (!readFileSync(at(file)).subarray(0, 4).equals(ZIP_MAGIC)) {
    problems.push(`${file} isn't a face the Watch app exported.`);
  }
}

for (const name of listed(ASSETS, ".webp")) {
  const id = name.replace(/\.webp$/, "");
  if (!ids.has(id))
    problems.push(`${ASSETS}/${name} is the preview of no listed face.`);
}
for (const name of listed(FILES, ".watchface")) {
  const id = name.replace(/\.watchface$/, "");
  if (!ids.has(id)) problems.push(`${FILES}/${name} is no listed face.`);
}

if (ids.size > 0) {
  if (!existsSync(at(WEB_BADGE))) {
    problems.push(
      `Apple's Add Apple Watch Face badge is missing from ${WEB_BADGE}.`,
    );
  }
  const badgeFiles = existsSync(at(IOS_BADGE))
    ? readdirSync(at(IOS_BADGE)).filter((name) => name !== "Contents.json")
    : [];
  if (badgeFiles.length === 0) {
    problems.push(
      `Apple's Add Apple Watch Face badge is missing from ${IOS_BADGE}.`,
    );
  }
}

if (problems.length > 0) {
  console.error(`\nThe Apple Watch faces don't match their files:\n`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(
    "\nHow to add a face is in apps/watch/README.md, under Sharing faces.\n",
  );
  process.exit(1);
}

console.log(
  ids.size === 0
    ? "No watch faces are listed."
    : ids.size === 1
      ? "The watch face matches its files."
      : `All ${ids.size} watch faces match their files.`,
);
