import nodemailer from 'nodemailer';

const getSmtpConfig = () => {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;

  if (!host || !user || !pass || !from) {
    throw new Error(
      'SMTP configuration is incomplete. Check SMTP environment variables.',
    );
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid SMTP_PORT configuration.');
  }

  return {
    host,
    port,
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
    from,
  };
};

const createTransporter = () => {
  const config = getSmtpConfig();

  return {
    transporter: nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.auth,
    }),
    from: config.from,
  };
};

export const verifySmtpConnection = async (): Promise<void> => {
  const { transporter } = createTransporter();
  await transporter.verify();
};

interface SendEmailOptions {
  to: string;
  subject: string;
  text?: string;
  html?: string;
}

export const sendEmail = async (
  options: SendEmailOptions,
): Promise<void> => {
  const { transporter, from } = createTransporter();

  if (!options.to || !options.subject || (!options.text && !options.html)) {
    throw new Error('Recipient, subject and email content are required.');
  }

  await transporter.sendMail({
    from: {
      name: 'HighStudy',
      address: from,
    },
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
  });
};
