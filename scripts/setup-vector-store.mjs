// Creates (or refreshes) the Purica knowledge vector store from ../knowledge/*.md.
// Usage: OPENAI_API_KEY=sk-... npm run setup:vector-store
// If OPENAI_VECTOR_STORE_ID is set, replaces that store's files in place instead
// of creating a new store (keeps the ID stable across knowledge refreshes).
import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KNOWLEDGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../knowledge");

const client = new OpenAI();

const files = fs.readdirSync(KNOWLEDGE_DIR).filter((f) => f.endsWith(".md"));
if (files.length === 0) throw new Error(`No .md files in ${KNOWLEDGE_DIR}`);
console.log(`Uploading ${files.length} knowledge files:`, files.join(", "));

let storeId = process.env.OPENAI_VECTOR_STORE_ID;
if (storeId && !/^vs_[A-Za-z0-9_-]+$/.test(storeId)) storeId = undefined; // ignore ".env.example" placeholder
if (storeId) {
  console.log(`Refreshing existing vector store ${storeId}`);
  for await (const vf of client.vectorStores.files.list(storeId)) {
    await client.vectorStores.files.delete(vf.id, { vector_store_id: storeId });
    await client.files.delete(vf.id).catch(() => {}); // remove the underlying file too
  }
} else {
  const store = await client.vectorStores.create({ name: "purica-knowledge" });
  storeId = store.id;
  console.log(`Created vector store ${storeId}`);
}

for (const name of files) {
  const file = await client.files.create({
    file: fs.createReadStream(path.join(KNOWLEDGE_DIR, name)),
    purpose: "assistants",
  });
  await client.vectorStores.files.createAndPoll(storeId, { file_id: file.id });
  console.log(`  ✓ ${name} (${file.id})`);
}

console.log(`\nDone. Set in .env.local / Vercel:\nOPENAI_VECTOR_STORE_ID=${storeId}`);
