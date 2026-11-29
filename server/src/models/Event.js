import mongoose from 'mongoose';

export const SENSORS = ['laser', 'reed', 'pir', 'flame'];
export const EVENT_TYPES = ['tripped', 'armed', 'disarmed', 'cleared'];

const eventSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true },
    sensor: { type: String, required: true, enum: SENSORS },
    type: { type: String, required: true, enum: EVENT_TYPES },
    photoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Photo', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
eventSchema.index({ createdAt: -1 }); // the dashboard timeline reads newest first

export const Event = mongoose.model('Event', eventSchema);
