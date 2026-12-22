import nodemailer from 'nodemailer';

import { env } from './env.js';

const createMailerTransport = () => nodemailer.createTransport({
  service: 'gmail',
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 12000,
  auth: {
    user: env.emailUser,
    pass: env.emailPass,
  },
});

export default createMailerTransport;
