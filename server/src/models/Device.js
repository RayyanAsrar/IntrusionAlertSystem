import mongoose from 'mongoose';

const deviceSchema = new mongoose.Schema({
  deviceId: { type: String, required: true, unique: true },
  lastSeen: { type: Date, default: null },
  rssi: { type: Number, default: null },
  state: { type: String, default: null },
  // Dashboard's wish for the board. Reset to 'armed' whenever the board says it rebooted (see /api/heartbeat).
  desired: { type: String, enum: ['armed', 'disarmed'], default: 'armed' },
});

export const Device = mongoose.model('Device', deviceSchema);
