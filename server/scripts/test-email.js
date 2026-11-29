// Sends ONE test alert email using server/.env (no database, no server needed). Run: npm run test-email
import { config } from '../src/config.js';
import { emailConfigured, sendAlertEmail, describeMailError } from '../src/services/mailer.js';

if (!emailConfigured()) {
  console.error('Set SMTP_USER and SMTP_APP_PASSWORD in server/.env first.');
  process.exit(1);
}
try {
  await sendAlertEmail({ sensor: 'laser', at: new Date() });
  console.log(`Test email sent to ${config.ALERT_TO}. Check the inbox (and spam), and open the dashboard link.`);
} catch (e) {
  console.error(`Send failed: ${describeMailError(e)}`); // never print the password
  process.exitCode = 1;
}
