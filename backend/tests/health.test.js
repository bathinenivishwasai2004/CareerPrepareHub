import { jest } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';

afterEach(() => jest.restoreAllMocks());

test('health reports disconnected database', async () => {
  await request(app).get('/api/health').expect(503);
});

test('health depends on a successful database ping', async () => {
  const ping = jest.fn().mockResolvedValueOnce({ ok: 1 }).mockRejectedValueOnce(new Error('offline'));
  jest.spyOn(mongoose, 'connection', 'get').mockReturnValue({
    readyState: 1, db: { admin: () => ({ ping }) },
  });
  await request(app).get('/api/health').expect(200);
  await request(app).get('/api/health').expect(503);
});
