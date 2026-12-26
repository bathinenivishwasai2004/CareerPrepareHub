import mongoose from 'mongoose';
import { env } from './env.js';
import logger from '../logger/index.js';

let cached = global.mongoose;

if (!cached) {
  cached = global.mongoose = { conn: null, promise: null };
}

const connectDB = async () => {
  const mongoURI = env.mongoUri;

  if (!mongoURI) {
    throw new Error('MONGODB_URI is missing in environment variables');
  }

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (cached.conn && mongoose.connection.readyState === 0) {
    cached.conn = null;
    cached.promise = null;
  }
  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      serverSelectionTimeoutMS: 10000,
    };

    cached.promise = mongoose.connect(mongoURI, opts).then((mongooseInstance) => {
      logger.info('MongoDB connected');
      return mongooseInstance;
    }).catch((err) => {
      cached.promise = null;
      if (err.code === 'ENOTFOUND' && err.syscall === 'querySrv') {
        throw new Error('MongoDB SRV record unavailable. Check the Atlas cluster status and MONGODB_URI hostname.');
      }
      throw err;
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
};

export default connectDB;
