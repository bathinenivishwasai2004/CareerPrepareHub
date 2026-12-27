// Dry run by default. Apply only against a reviewed environment after a backup.
import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config();
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
const apply = process.argv.includes('--apply') && process.argv.includes('--confirm-progress-rebuild');
const db = await mongoose.createConnection(process.env.MONGODB_URI,
  { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 }).asPromise();
try {
  const cursor = db.db.collection('submissions').aggregate([
    { $match: { mode: 'submit', userId: { $ne: null }, problemId: { $ne: null },
      status: { $in: ['Accepted', 'Wrong Answer', 'Compilation Error', 'Runtime Error', 'Time Limit Exceeded', 'Memory Limit Exceeded'] } } },
    { $group: { _id: { user: '$userId', questionId: '$problemId' }, attempts: { $sum: 1 },
      accepted: { $max: { $cond: [{ $eq: ['$status', 'Accepted'] }, 1, 0] } },
      lastAttemptAt: { $max: '$finishedAt' } } },
  ], { allowDiskUse: true });
  let records = 0;
  let writes = 0;
  const operations = [];
  for await (const item of cursor) {
    records += 1;
    if (!apply) continue;
    operations.push({ updateOne: {
      filter: { user: item._id.user, questionType: 'coding', questionId: item._id.questionId },
      update: { $set: { attempts: item.attempts, isCorrect: Boolean(item.accepted),
        lastAttemptAt: item.lastAttemptAt || new Date() } }, upsert: true,
    } });
    if (operations.length >= 100) {
      await db.db.collection('progresses').bulkWrite(operations, { ordered: false });
      writes += operations.length;
      operations.length = 0;
    }
  }
  if (operations.length) {
    await db.db.collection('progresses').bulkWrite(operations, { ordered: false });
    writes += operations.length;
  }
  console.log(JSON.stringify({ mode: apply ? 'applied' : 'dry-run', questionProgressRecords: records, writes }));
} finally { await db.close(); }
