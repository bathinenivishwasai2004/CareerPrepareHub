// Read-only by default. Explicitly opt in to deletion with all three flags.
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config();
const args = new Set(process.argv.slice(2));
const beforeArg = [...args].find(arg => arg.startsWith('--before='));
const before = beforeArg ? new Date(beforeArg.slice('--before='.length)) : null;
if (!before || Number.isNaN(before.getTime()) || before >= new Date()) {
  throw new Error('Supply a valid past cutoff: --before=YYYY-MM-DD');
}
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
const apply = args.has('--apply') && args.has('--confirm-delete-legacy-runs');
const db = await mongoose.createConnection(process.env.MONGODB_URI,
  { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 }).asPromise();
try {
  const collection = db.db.collection('submissions');
  const filter = { mode: 'run', createdAt: { $lt: before } };
  const count = await collection.countDocuments(filter);
  if (!apply) {
    console.log(JSON.stringify({ mode: 'dry-run', matchingLegacyRuns: count, before: before.toISOString() }));
  } else {
    const result = await collection.deleteMany(filter);
    console.log(JSON.stringify({ mode: 'applied', deletedLegacyRuns: result.deletedCount }));
  }
} finally {
  await db.close();
}
