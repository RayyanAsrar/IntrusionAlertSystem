// Create or reset the single dashboard admin. Usage (from server/): npm run create-admin -- <username>
// The password is typed into this terminal with no echo. It is never an argument (shell history) and never printed.
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { User } from '../src/models/index.js';
import { hashPassword } from '../src/auth/password.js';

const MIN_LENGTH = 12;

function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new Error('This script needs an interactive terminal (stdin is not a TTY).'));
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.removeListener('data', onData);
          process.stdout.write('\n');
          return resolve(value);
        }
        if (ch === '\u0003') { // Ctrl+C
          process.stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

const username = process.argv[2]?.trim();
if (!username || username.length > 64) {
  console.error('Usage: npm run create-admin -- <username>');
  process.exit(1);
}

const password = await askHidden(`Password for "${username}" (min ${MIN_LENGTH} chars): `);
if (password.length < MIN_LENGTH) {
  console.error(`Password must be at least ${MIN_LENGTH} characters.`);
  process.exit(1);
}
const again = await askHidden('Repeat password: ');
if (again !== password) {
  console.error('Passwords do not match. Nothing was changed.');
  process.exit(1);
}

await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
// Single admin: refuse to quietly add a second account.
const others = await User.countDocuments({ username: { $ne: username } });
if (others > 0) {
  console.error('A different admin user already exists. This project uses a single admin; delete that user first.');
  await mongoose.disconnect();
  process.exit(1);
}
const existed = await User.exists({ username });
await User.findOneAndUpdate({ username }, { $set: { passwordHash: await hashPassword(password) } }, { upsert: true });
console.log(existed ? `Password updated for "${username}".` : `Admin "${username}" created.`);
await mongoose.disconnect();
