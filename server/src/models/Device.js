import mongoose from 'mongoose';

const deviceSchema = new mongoose.Schema({
  deviceId: { type: String, required: true, unique: true },
  lastSeen: { type: Date, default: null },
  rssi: { type: Number, default: null },
  state: { type: String, default: null },
});

export const Device = mongoose.model('Device', deviceSchema);
