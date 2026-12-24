import createMailerTransport from '../config/mailer.js';
import nodemailer from 'nodemailer';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';
import logger from '../logger/index.js';
import { ApiError } from '../middleware/error.middleware.js';

const hasMailerConfig = () => Boolean(env.emailUser && env.emailPass);

const buildTransporter = () => {
  if (!hasMailerConfig()) {
    return null;
  }

  return createMailerTransport();
};

export const sendOtpEmail = async ({ to, otp, subject = 'Your OTP Code' }) => {
  const gmail = Boolean(env.gmailClientSecret || env.gmailRefreshToken);
  const transporter = gmail || env.brevoApiKey ? null : buildTransporter();

  if (!gmail && !transporter && !env.brevoApiKey) {
    if (env.nodeEnv !== 'development' || process.env.VERCEL) {
      throw new ApiError('Email delivery is not configured', 503, 'MAIL_UNAVAILABLE');
    }
    logger.info(`[MAIL_STUB] Development OTP for ${to}: ${otp}`);
    return;
  }

  const message = {
    to,
    subject,
    html: `
      <div style="font-family: Arial, sans-serif; background:#f4f6f8; padding:20px;">
        <div style="max-width:500px; margin:auto; background:white; padding:30px; border-radius:10px; text-align:center;">
          <h2 style="color:#333; margin-top:0;">CareerPrepHub Verification</h2>
          <p style="color:#555;">Use the OTP below to complete your request:</p>
          <div style="font-size:32px; font-weight:bold; letter-spacing:5px; margin:20px 0; color:#007bff;">
            ${otp}
          </div>
          <p style="color:#777;">This code expires in ${env.otpExpiryMinutes} minutes.</p>
          <hr style="margin:20px 0; border:none; border-top:1px solid #e5e7eb;" />
          <p style="font-size:12px; color:#aaa; margin-bottom:0;">
            If you didn’t request this, you can safely ignore this email.
          </p>
        </div>
      </div>
    `,
    text: `Your OTP is ${otp}. This code expires in ${env.otpExpiryMinutes} minutes. If you didn't request this, you can safely ignore this email.`,
  };

  try {
    if (gmail) {
      if (!env.googleClientId || !env.gmailClientSecret || !env.gmailRefreshToken || !env.emailUser) {
        throw new Error('Incomplete Gmail configuration');
      }
      const client = new OAuth2Client(env.googleClientId, env.gmailClientSecret);
      client.setCredentials({ refresh_token: env.gmailRefreshToken });
      const { token } = await client.getAccessToken();
      if (!token) throw new Error('Missing Gmail access token');
      const mime = await nodemailer.createTransport({
        streamTransport: true, buffer: true, newline: 'windows',
      }).sendMail({ ...message, from: { name: 'CareerPrepHub', address: env.emailUser } });
      const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ raw: mime.message.toString('base64url') }),
      });
      if (!response.ok) {
        logger.warn('Gmail API rejected OTP delivery, HTTP ' + response.status);
        throw new Error('Gmail delivery failed');
      }
      return;
    }
    if (env.brevoApiKey) {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': env.brevoApiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          sender: { name: 'CareerPrepHub', email: process.env.EMAIL_FROM?.trim() || env.emailUser },
          to: [{ email: to }],
          subject,
          htmlContent: message.html,
          textContent: message.text,
        }),
      });
      if (!response.ok) throw new Error('Mail rejected');
      return;
    }
    await transporter.sendMail({ ...message, from: `"CareerPrepHub" <${env.emailUser}>` });
  } catch {
    throw new ApiError('Email delivery is temporarily unavailable. Please retry later.', 503, 'MAIL_UNAVAILABLE');
  }
};

export const sendResetOtpEmail = async ({ to, otp }) => {
  await sendOtpEmail({
    to,
    otp,
    subject: 'CareerPrepHub Password Reset OTP',
  });
};
