import mongoose from 'mongoose';

// Small server-wide choices made from the dashboard (so far only the recognition model). One document per key.
const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: String, required: true },
});

export const Setting = mongoose.model('Setting', settingSchema);
