import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { createWriteStream, existsSync } from "fs";
import { get as httpsGet } from "https";
import { get as httpGet } from "http";
import { basename } from "path";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Point this at your Firebase service account key JSON
const serviceAccount = JSON.parse(
  (await import("fs")).readFileSync(join(__dirname, "serviceAccountKey.json"), "utf8")
);

initializeApp({ credential: cert(serviceAccount) });
const db = getFirestore();

function sanitize(label) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const get = url.startsWith("https") ? httpsGet : httpGet;
    const file = createWriteStream(dest);
    get(url, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        file.close();
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) { file.close(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      res.pipe(file);
      file.on("finish", () => file.close(resolve));
    }).on("error", reject);
  });
}

const snap = await db.collection("sounds").get();
for (const docSnap of snap.docs) {
  const s = docSnap.data();
  if (s.url.startsWith("/")) { console.log(`SKIP (local): ${s.label}`); continue; }

  const filename = sanitize(s.label) + ".mp3";
  const dest = join(__dirname, "sounds", filename);
  const newUrl = "/sounds/" + filename;

  if (existsSync(dest)) {
    console.log(`EXISTS: ${filename} — updating Firestore url`);
  } else {
    process.stdout.write(`Downloading ${s.label} ... `);
    try {
      await download(s.url, dest);
      console.log("done");
    } catch (e) {
      console.log(`FAILED: ${e.message}`);
      continue;
    }
  }

  await docSnap.ref.update({ url: newUrl });
  console.log(`  Updated Firestore: ${s.label} -> ${newUrl}`);
}

console.log("\nAll done. Commit the sounds/ folder and push.");
