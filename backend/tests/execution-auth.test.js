import request from 'supertest';
import app from '../src/app.js';

test('execution, run result and submission history require a verified user', async () => {
  await request(app).post('/api/run').send({}).expect(401);
  await request(app).post('/api/submit').send({}).expect(401);
  await request(app).get('/api/runs/11111111-1111-4111-8111-111111111111').expect(401);
  await request(app).get('/api/submissions/me').expect(401);
  await request(app).get('/api/submissions/question/507f1f77bcf86cd799439011').expect(401);
  await request(app).get('/api/submissions/507f1f77bcf86cd799439011').expect(401);
});
