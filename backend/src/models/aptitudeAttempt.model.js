import mongoose from 'mongoose';

const aptitudeAttemptSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AptitudeQuestion', required: true },
  isCorrect: { type: Boolean, required: true },
  answeredAt: { type: Date, default: Date.now },
}, { timestamps: true });

aptitudeAttemptSchema.index({ userId: 1, questionId: 1 }, { unique: true });

export default mongoose.model('AptitudeAttempt', aptitudeAttemptSchema);
