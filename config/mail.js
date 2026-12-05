import nodemailer from 'nodemailer';

let transporter = null;

export const isMailConfigured = () => {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
};

const getTransporter = () => {
  if (transporter) return transporter;
  if (!isMailConfigured()) return null;

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST.trim(),
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: {
      user: process.env.SMTP_USER.trim(),
      pass: process.env.SMTP_PASS.trim(),
    },
  });

  return transporter;
};

export const sendEmail = async ({ to, subject, html, text }) => {
  const from = process.env.MAIL_FROM?.trim() || 'SaylaniHub <noreply@saylanihub.edu>';
  const client = getTransporter();

  if (!client) {
    console.info(`[Mail Preview] To: ${to} | Subject: ${subject}`);
    return { delivered: false, preview: true };
  }

  try {
    const info = await client.sendMail({
      from,
      to,
      subject,
      text: text || '',
      html,
    });
    return { delivered: true, messageId: info.messageId };
  } catch (err) {
    console.error('[Mail] Delivery error:', err.message);
    return { delivered: false, error: err.message };
  }
};
