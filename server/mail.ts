import nodemailer from 'nodemailer';

const transport = nodemailer.createTransport({ url: process.env.SMTP_URL ?? 'smtp://127.0.0.1:1025', pool: true });
export const APP_URL = 'http://localhost:8080';

/** Sends in the background: a mail failure is logged and never fails the request. */
export function sendMail(to: string, subject: string, text: string) {
  transport.sendMail({ from: 'Fernhill Hardware <shop@shop.test>', to, subject, text })
    .catch((err) => console.error(`mail "${subject}" failed:`, err.message));
}
