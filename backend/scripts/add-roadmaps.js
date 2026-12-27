import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { Roadmap, RoadmapStage, RoadmapTopic, UserRoadmapProgress } from '../src/models/roadmap.model.js';

const data = JSON.parse(await fs.readFile(new URL('./data/additional-roadmaps.json', import.meta.url)));
if (data.length !== 10 || new Set(data.map(r => r.slug)).size !== 10) throw Error('Expected 10 unique roadmaps');
try {
  await mongoose.connect(env.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
  const before = await Roadmap.find().sort('_id').lean();
  const progressBefore = await UserRoadmapProgress.find().sort('_id').lean();
  const ids = before.map(r => r._id);
  const stagesBefore = await RoadmapStage.find({ roadmapId: { $in: ids } }).sort('_id').lean();
  const topicsBefore = await RoadmapTopic.find({ roadmapId: { $in: ids } }).sort('_id').lean();
  const existing = new Set(before.map(r => r.slug));
  const additions = data.filter(r => !existing.has(r.slug));
  for (const { stages, ...roadmap } of additions) {
    const r = new Roadmap(roadmap);
    await r.validate();
    for (const [index, { topics, ...stage }] of stages.entries()) {
      const s = new RoadmapStage({ ...stage, roadmapId: r._id, order: index + 1 });
      await s.validate();
      for (const [j, topic] of topics.entries()) {
        await new RoadmapTopic({ ...topic, stageId: s._id, roadmapId: r._id, order: j + 1 }).validate();
      }
    }
  }
  console.log(JSON.stringify({ existing: before.map(r => r.title), additions: additions.map(r => r.title) }));
  if (process.argv.includes('--apply') && additions.length) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        for (const { stages, ...roadmap } of additions) {
          const [r] = await Roadmap.create([{ ...roadmap, isPublished: true }], { session });
          for (const [index, { topics, ...stage }] of stages.entries()) {
            const [s] = await RoadmapStage.create([{ ...stage, roadmapId: r._id, order: index + 1 }], { session });
            await RoadmapTopic.create(topics.map((topic, j) => ({
              ...topic, stageId: s._id, roadmapId: r._id, order: j + 1,
            })), { session, ordered: true });
          }
        }
      });
    } finally { await session.endSession(); }
  }
  const unchanged = [
    [before, await Roadmap.find({ _id: { $in: ids } }).sort('_id').lean()],
    [stagesBefore, await RoadmapStage.find({ roadmapId: { $in: ids } }).sort('_id').lean()],
    [topicsBefore, await RoadmapTopic.find({ roadmapId: { $in: ids } }).sort('_id').lean()],
    [progressBefore, await UserRoadmapProgress.find().sort('_id').lean()],
  ].every(([a, b]) => JSON.stringify(a) === JSON.stringify(b));
  const added = await Roadmap.find({ slug: { $in: data.map(r => r.slug) } }).lean();
  const addedIds = added.map(r => r._id);
  console.log(JSON.stringify({
    originalRecordsUnchanged: unchanged, publishedRoadmaps: await Roadmap.countDocuments({ isPublished: true }),
    additionalRoadmaps: added.length,
    additionalStages: await RoadmapStage.countDocuments({ roadmapId: { $in: addedIds } }),
    additionalTopics: await RoadmapTopic.countDocuments({ roadmapId: { $in: addedIds } }),
  }));
  if (!unchanged) throw Error('Existing records changed during verification');
} finally { await mongoose.disconnect(); }
